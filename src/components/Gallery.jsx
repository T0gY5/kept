import { useState, useEffect, useCallback, useMemo } from "react";
import { supabase } from "../supabaseClient";

import "./Gallery.css";

// Уменьшает фото до 1024 px прямо в браузере (функции не нужно качать тяжёлый файл)
const makeSmallBase64 = async (url, maxSide = 1024) => {
  const blob = await (await fetch(url)).blob();
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
};

// Сколько фото ИИ размечает одновременно при пакетной разметке.
// Если станет больше ошибок «не отвечает», уменьши до 1 или 2.
const AI_PARALLEL = 3;

// Сжатие для тарифа Free: до 2048 px по длинной стороне, JPEG 80%
const compressImage = async (file, maxSide = 2048, quality = 0.8) => {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  return blob && blob.size < file.size ? blob : file;
};

const GB = 1024 ** 3;
const MB = 1024 ** 2;

const formatSize = (bytes) => {
  if (bytes >= GB) return `${(bytes / GB).toLocaleString("ru-RU", { maximumFractionDigits: 2 })} ГБ`;
  return `${Math.ceil(bytes / MB)} МБ`;
};

// Тарифы. Здесь только названия и цены; сами лимиты лежат в таблице app_settings.
const PLANS = {
  free: {
    name: "Free",
    price: "0 ₸",
    features: ["До 3 альбомов", "1 ГБ хранилища", "Сжатие фото", "3 ИИ-генерации тегов (разово)"]
  },
  base: {
    name: "Basic",
    price: "1 990 ₸",
    regularPrice: "5 000 ₸", // цена после раннего доступа
    features: ["Альбомы без ограничений", "15 ГБ хранилища", "Оригинальное качество фото", "50 ИИ-генераций тегов в месяц"]
  },
  pro: {
    name: "Pro",
    price: "4 990 ₸",
    regularPrice: "10 000 ₸",
    features: [
      "Альбомы без ограничений",
      "100 ГБ хранилища",
      "Оригинальное качество фото",
      "300 ИИ-генераций тегов в месяц",
      "Пакетная загрузка с автотегами"
    ]
  }
};

const formatDate = (iso) =>
  new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" });

// Занятое место с полоской заполнения: жёлтая после 80%, красная, когда место кончилось
function StorageMeter({ used, limit }) {
  const ratio = limit > 0 ? used / limit : 0;
  const level = ratio >= 1 ? "full" : ratio >= 0.8 ? "warn" : "";
  // Минимум 3%, чтобы даже несколько мегабайт было видно на полоске
  const width = used > 0 ? Math.min(100, Math.max(3, ratio * 100)) : 0;
  const label = `Место: ${formatSize(used)} из ${formatSize(limit)}`;

  return (
    <div className="storage-meter">
      <span>{label}</span>
      <div
        className="storage-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.round(ratio * 100))}
      >
        <div className={`storage-fill ${level}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

/* ---------- Мелкие компоненты (вынесены наружу, чтобы не пересоздаваться при каждом рендере) ---------- */

// Обложка альбома: одно большое фото слева и два маленьких справа, как в Pinterest
function AlbumCover({ photos }) {
  if (photos.length === 0) {
    return <div className="album-cover empty">Пока пусто</div>;
  }
  return (
    <div className="album-cover">
      <div className="album-cover-main">
        <img src={photos[0].url} alt="" loading="lazy" />
      </div>
      <div className="album-cover-side">
        <div>{photos[1] && <img src={photos[1].url} alt="" loading="lazy" />}</div>
        <div>{photos[2] && <img src={photos[2].url} alt="" loading="lazy" />}</div>
      </div>
    </div>
  );
}

// Окно «Создать альбом»: название + выбор фото
function CreateAlbumModal({ photos, onCreate, onClose }) {
  const [title, setTitle] = useState("");
  const [selected, setSelected] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const toggle = (id) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const submit = async (e) => {
    e.preventDefault();
    const name = title.trim();
    if (!name) {
      setError("Введите название альбома.");
      return;
    }
    if (busy) return;
    setBusy(true);
    const album = await onCreate(name, selected);
    setBusy(false);
    if (album) onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="modal-header">
          <h2>Создать альбом</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Закрыть">
            &times;
          </button>
        </div>

        <label className="field-label" htmlFor="album-title">Название</label>
        <input
          id="album-title"
          className="field-input"
          placeholder="Например: Отпуск, Архитектура, Коты"
          value={title}
          maxLength={80}
          autoFocus
          aria-invalid={error ? "true" : "false"}
          onChange={(e) => {
            setTitle(e.target.value);
            setError("");
          }}
        />
        {error && <p className="field-error" role="alert">{error}</p>}

        <div className="field-label">
          Фото в альбом {selected.length > 0 && <span className="muted">· выбрано {selected.length}</span>}
        </div>
        <div className="pick-grid">
          {photos.map((p) => (
            <button
              type="button"
              key={p.id}
              className={`pick-item ${selected.includes(p.id) ? "selected" : ""}`}
              onClick={() => toggle(p.id)}
              aria-pressed={selected.includes(p.id)}
            >
              <img src={p.url} alt={p.description || p.caption} loading="lazy" />
              {selected.includes(p.id) && <span className="pick-check">&#10003;</span>}
            </button>
          ))}
          {photos.length === 0 && <p className="muted">Фотографий пока нет — альбом можно создать пустым.</p>}
        </div>

        <div className="modal-footer">
          <button type="button" className="pill-btn" onClick={onClose}>Отмена</button>
          <button type="submit" className="red-btn" disabled={busy}>
            {busy ? "Создаём..." : "Создать"}
          </button>
        </div>
      </form>
    </div>
  );
}

// Окно «Сохранить в альбом»: список альбомов с галочками + быстрое создание нового
function AlbumPickerModal({ photoIds, albums, onToggle, onAddMany, onCreate, onClose }) {
  const many = photoIds.length > 1;
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const name = title.trim();
    if (!name || busy) return;
    setBusy(true);
    const album = await onCreate(name, photoIds);
    setBusy(false);
    if (album) setTitle("");
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal small" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{many ? `Сохранить в альбом: ${photoIds.length} фото` : "Сохранить в альбом"}</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Закрыть">
            &times;
          </button>
        </div>

        <div className="picker-list">
          {albums.length === 0 && <p className="muted">Альбомов пока нет. Создайте первый ниже.</p>}
          {albums.map((a) => {
            const missing = photoIds.filter((id) => !a.items.some((i) => i.photo_id === id));
            const inAlbum = missing.length === 0;
            return (
              <button
                type="button"
                key={a.id}
                className="picker-row"
                // Для нескольких фото только добавляем, чтобы случайно не убрать всё разом
                onClick={() => (many ? onAddMany(a, missing) : onToggle(a, photoIds[0]))}
                disabled={busy || (many && inAlbum)}
              >
                <span className="picker-thumb">
                  {a.photos[0] ? <img src={a.photos[0].url} alt="" /> : null}
                </span>
                <span className="picker-title">{a.title}</span>
                <span className={`picker-state ${inAlbum ? "on" : ""}`}>
                  {inAlbum ? "Сохранено ✓" : "Сохранить"}
                </span>
              </button>
            );
          })}
        </div>

        <form className="picker-new" onSubmit={submit}>
          <input
            className="field-input"
            placeholder="Название нового альбома"
            value={title}
            maxLength={80}
            onChange={(e) => setTitle(e.target.value)}
          />
          <button type="submit" className="red-btn" disabled={!title.trim() || busy}>
            Создать
          </button>
        </form>
      </div>
    </div>
  );
}

// ---------- Имитация оплаты ----------
// Данные карты нигде не сохраняются и никуда не отправляются, живут только в этом окне.
const formatCardNumber = (v) =>
  v.replace(/\D/g, "").slice(0, 16).replace(/(.{4})/g, "$1 ").trim();

const formatExpiry = (v) => {
  const d = v.replace(/\D/g, "").slice(0, 4);
  return d.length > 2 ? d.slice(0, 2) + "/" + d.slice(2) : d;
};

function validateCard({ name, number, expiry, cvc }) {
  if (!name.trim()) return "Укажите имя на карте.";
  const digits = number.replace(/\s/g, "");
  if (digits.length !== 16) return "Номер карты должен состоять из 16 цифр.";
  const m = /^(\d{2})\/(\d{2})$/.exec(expiry);
  if (!m) return "Укажите срок действия в формате ММ/ГГ.";
  const month = Number(m[1]);
  const year = 2000 + Number(m[2]);
  if (month < 1 || month > 12) return "Неверный месяц в сроке действия.";
  const now = new Date();
  if (year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1)) {
    return "Срок действия карты истёк.";
  }
  if (!/^\d{3}$/.test(cvc)) return "CVC состоит из 3 цифр.";
  return null;
}

// Окно тарифов: выбор -> карта -> обработка -> чек
function UpgradeModal({ reason, usage, onPay, onClose }) {
  const [step, setStep] = useState("plans"); // plans | card | processing | done
  const [target, setTarget] = useState(null); // "base" | "pro"
  const [startPlan] = useState(usage.plan);
  // Причина фиксируется при открытии: после оплаты расход и тариф меняются
  const [reasonText] = useState(
    () =>
      ({
        albums: `На тарифе Free можно создать до ${usage.albumLimit} альбомов.`,
        ai:
          usage.plan === "free"
            ? `Пробные ИИ-генерации тегов закончились (${usage.aiLimit} из ${usage.aiLimit}).`
            : `Лимит ИИ-генераций на этот месяц исчерпан (${usage.aiLimit}).`,
        batch: "Пакетная загрузка и разметка сразу всех фото доступны в Pro.",
        storage: `Не хватает места: занято ${formatSize(usage.storageUsed)} из ${formatSize(usage.storageLimit)}.`
      })[reason]
  );
  const [card, setCard] = useState({ name: "", number: "", expiry: "", cvc: "" });
  const [error, setError] = useState("");
  const [receipt] = useState(() => ({
    order: String(Math.floor(10000000 + Math.random() * 90000000)),
    date: new Date()
  }));

  const locked = step === "processing";
  const close = () => {
    if (!locked) onClose();
  };

  const chosen = target ? PLANS[target] : null;

  const choose = (id) => {
    setTarget(id);
    setStep("card");
  };

  const pay = async (e) => {
    e.preventDefault();
    const problem = validateCard(card);
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    setStep("processing");

    await new Promise((resolve) => setTimeout(resolve, 1800)); // «банк думает»

    const result = await onPay(target);
    if (!result.ok) {
      setError(result.msg);
      setStep("card");
      return;
    }
    setStep("done");
  };

  return (
    <div className="modal-backdrop" onClick={close}>
      <div className={`modal ${step === "plans" ? "wide" : ""}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>
            {step === "plans" && "Выберите тариф"}
            {step === "card" && "Оплата"}
            {step === "processing" && "Обработка платежа"}
            {step === "done" && "Оплата прошла"}
          </h2>
          {!locked && (
            <button type="button" className="modal-close" onClick={close} aria-label="Закрыть">
              &times;
            </button>
          )}
        </div>

        {step === "plans" && (
          <>
            {reasonText && <p className="upgrade-reason">{reasonText}</p>}

            <div className="plan-cols">
              {Object.entries(PLANS).map(([id, p]) => (
                <div className={`plan-col ${id === "pro" ? "featured" : ""}`} key={id}>
                  <h3>{p.name}</h3>
                  <p className="plan-price">
                    <strong>{p.price}</strong>
                    <span className="muted"> / месяц</span>
                  </p>
                  
                  {id === startPlan ? (
                    <span className="plan-action current">Текущий тариф</span>
                  ) : id === "free" ? (
                    <span className="plan-action" aria-hidden="true" />
                  ) : (
                    <button
                      type="button"
                      className={`plan-action ${id === "pro" ? "primary" : ""}`}
                      onClick={() => choose(id)}
                    >
                      Перейти на {p.name}
                    </button>
                  )}
                  <ul>
                    {p.features.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </>
        )}

        {step === "card" && (
          <form className="pay-form" onSubmit={pay} noValidate>
            <div className="pay-summary">
              <span>{chosen.name}, подписка на месяц</span>
              <strong>{chosen.price}</strong>
            </div>
            <label className="field-label" htmlFor="pay-name">Имя на карте</label>
            <input
              id="pay-name"
              className="field-input"
              placeholder="IVAN IVANOV"
              autoComplete="off"
              value={card.name}
              onChange={(e) => setCard({ ...card, name: e.target.value.toUpperCase() })}
            />

            <label className="field-label" htmlFor="pay-number">Номер карты</label>
            <input
              id="pay-number"
              className="field-input"
              placeholder="0000 0000 0000 0000"
              inputMode="numeric"
              autoComplete="off"
              value={card.number}
              onChange={(e) => setCard({ ...card, number: formatCardNumber(e.target.value) })}
            />

            <div className="pay-row">
              <div>
                <label className="field-label" htmlFor="pay-expiry">Срок действия</label>
                <input
                  id="pay-expiry"
                  className="field-input"
                  placeholder="ММ/ГГ"
                  inputMode="numeric"
                  autoComplete="off"
                  value={card.expiry}
                  onChange={(e) => setCard({ ...card, expiry: formatExpiry(e.target.value) })}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="pay-cvc">CVC</label>
                <input
                  id="pay-cvc"
                  className="field-input"
                  placeholder="123"
                  inputMode="numeric"
                  autoComplete="off"
                  value={card.cvc}
                  onChange={(e) => setCard({ ...card, cvc: e.target.value.replace(/\D/g, "").slice(0, 3) })}
                />
              </div>
            </div>

            {error && <p className="pay-error" role="alert">{error}</p>}

            <div className="modal-footer">
              <button type="button" className="pill-btn" onClick={() => { setError(""); setStep("plans"); }}>
                Назад
              </button>
              <button type="submit" className="red-btn">Оплатить</button>
            </div>
          </form>
        )}

        {step === "processing" && (
          <div className="pay-processing">
            <div className="spinner" aria-hidden="true" />
            <p>Связываемся с банком. Не закрывайте окно.</p>
          </div>
        )}

        {step === "done" && (
          <div className="pay-done">
            <div className="pay-done-icon" aria-hidden="true">&#10003;</div>
            <p className="pay-done-title">Тариф {chosen.name} подключён</p>

            <dl className="receipt">
              <div><dt>Заказ</dt><dd>№ {receipt.order}</dd></div>
              <div><dt>Дата</dt><dd>{receipt.date.toLocaleString("ru-RU", { dateStyle: "long", timeStyle: "short" })}</dd></div>
              <div><dt>Тариф</dt><dd>{chosen.name}, 1 месяц</dd></div>
              <div><dt>Карта</dt><dd>•••• {card.number.replace(/\s/g, "").slice(-4)}</dd></div>
              <div><dt>Сумма</dt><dd>{chosen.price}</dd></div>
            </dl>

            <div className="modal-footer">
              <button type="button" className="red-btn" onClick={onClose}>Готово</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Окно подтверждения вместо системного confirm()
function ConfirmDialog({
  title,
  text,
  sections,
  confirmLabel = "Да",
  cancelLabel = "Отмена",
  danger = false,
  emphasizeCancel = false,
  onDone
}) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onDone(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDone]);

  return (
    <div className="modal-backdrop" onClick={() => onDone(false)}>
      <div
        className="modal small"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="dialog-title" className="dialog-title">{title}</h2>
        {text && <p className="dialog-text">{text}</p>}

        {sections &&
          sections.map((sec) => (
            <div className={`dialog-section ${sec.tone || ""}`} key={sec.heading}>
              <p className="dialog-section-title">{sec.heading}</p>
              <ul>
                {sec.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ))}

        <div className="modal-footer">
          {/* Фокус на безопасной кнопке, чтобы случайный Enter ничего не удалил.
              emphasizeCancel: главной (залитой) становится кнопка «остаться», а опасное действие уходит в контур. */}
          {emphasizeCancel ? (
            <>
              <button type="button" className="outline-danger-btn" onClick={() => onDone(true)}>
                {confirmLabel}
              </button>
              <button type="button" className="red-btn" onClick={() => onDone(false)} autoFocus>
                {cancelLabel}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="pill-btn" onClick={() => onDone(false)} autoFocus>
                {cancelLabel}
              </button>
              <button type="button" className={`red-btn ${danger ? "danger" : ""}`} onClick={() => onDone(true)}>
                {confirmLabel}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// Окно ввода текста вместо системного prompt()
function PromptDialog({
  title,
  label,
  initial = "",
  placeholder = "",
  hint = "",
  confirmLabel = "Сохранить",
  allowEmpty = false,
  maxLength = 60,
  onDone
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onDone(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDone]);

  const submit = (e) => {
    e.preventDefault();
    const v = value.trim();
    if (!v && !allowEmpty) {
      setError("Введите значение.");
      return;
    }
    onDone(v);
  };

  return (
    <div className="modal-backdrop" onClick={() => onDone(null)}>
      <form className="modal small" onClick={(e) => e.stopPropagation()} onSubmit={submit} noValidate>
        <h2 className="dialog-title">{title}</h2>

        <label className="field-label" htmlFor="dialog-input">{label}</label>
        <input
          id="dialog-input"
          className="field-input"
          value={value}
          placeholder={placeholder}
          maxLength={maxLength}
          autoFocus
          autoComplete="off"
          aria-invalid={error ? "true" : "false"}
          onChange={(e) => {
            setValue(e.target.value);
            setError("");
          }}
        />
        {error && <p className="field-error" role="alert">{error}</p>}
        {hint && !error && <p className="dialog-hint">{hint}</p>}

        <div className="modal-footer">
          <button type="button" className="pill-btn" onClick={() => onDone(null)}>Отмена</button>
          <button type="submit" className="red-btn">{confirmLabel}</button>
        </div>
      </form>
    </div>
  );
}

/* ---------- Основной компонент ---------- */

export default function Gallery({ session, profile, onLogout }) {
  const [photos, setPhotos] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [loadingPhotos, setLoadingPhotos] = useState(true);

  const [lightboxIndex, setLightboxIndex] = useState(null);

  // Поиск по тегам (вкладка «Загруженные») и ИИ-разметка
  const [search, setSearch] = useState("");
  const [analyzingIds, setAnalyzingIds] = useState([]);

  // Вкладки и альбомы
  const [view, setView] = useState("photos"); // "photos" | "albums"
  const [albums, setAlbums] = useState([]);
  const [albumSearch, setAlbumSearch] = useState("");
  const [openAlbumId, setOpenAlbumId] = useState(null);
  const [creatingAlbum, setCreatingAlbum] = useState(false);
  const [pickerPhoto, setPickerPhoto] = useState(null);
  const [bulkIds, setBulkIds] = useState(null); // найденные поиском фото для добавления в альбом

  // Тариф, расход и лимиты (приходят из базы). null, пока не загрузились.
  const [usage, setUsage] = useState(null);
  const [upgradeReason, setUpgradeReason] = useState(null); // null | "manual" | "albums" | "ai" | "batch" | "storage"
  const [batchProgress, setBatchProgress] = useState(null); // { done, total } или null

  // Свои окна вместо системных alert / confirm / prompt
  const [dialog, setDialog] = useState(null);
  const [toasts, setToasts] = useState([]);

  const askConfirm = (options) =>
    new Promise((resolve) => setDialog({ kind: "confirm", ...options, resolve }));

  const askText = (options) =>
    new Promise((resolve) => setDialog({ kind: "prompt", ...options, resolve }));

  // Короткое сообщение внизу экрана (type: "error" | "info")
  const notify = (message, type = "error") => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 7000);
  };

  const plan = usage?.plan || "free";
  const isPro = plan === "pro";
  const aiLeft = usage ? Math.max(0, usage.aiLimit - usage.aiUsed) : 0;
  const albumLimit = usage?.albumLimit ?? null; // null = без ограничения
  const albumsFull = albumLimit !== null && albums.length >= albumLimit;

  // ИИ-лимит кончился: на Free и Базе предлагаем тариф выше, на Pro выше некуда
  const showAiLimit = () => {
    if (isPro) notify("Лимит ИИ-генераций на этот месяц исчерпан. Он обновится 1-го числа.", "info");
    else setUpgradeReason("ai");
  };

  const visiblePhotos = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return photos;
    return photos.filter((p) => {
      const text = [...(p.tags || []), p.caption || ""].join(" ").toLowerCase();
      return text.includes(q);
    });
  }, [photos, search]);

  // Альбомы вместе с готовыми объектами фото (новые сверху)
  const albumsResolved = useMemo(() => {
    const byId = new Map(photos.map((p) => [p.id, p]));
    return albums.map((a) => ({
      ...a,
      photos: a.items.map((i) => byId.get(i.photo_id)).filter(Boolean)
    }));
  }, [albums, photos]);

  const visibleAlbums = useMemo(() => {
    const q = albumSearch.trim().toLowerCase();
    if (!q) return albumsResolved;
    return albumsResolved.filter((a) => a.title.toLowerCase().includes(q));
  }, [albumsResolved, albumSearch]);

  const openAlbum = albumsResolved.find((a) => a.id === openAlbumId) || null;

  // Список фото, по которому листает окно просмотра
  const gridPhotos = useMemo(() => {
    if (view === "albums") return openAlbum ? openAlbum.photos : [];
    return visiblePhotos;
  }, [view, openAlbum, visiblePhotos]);

  /* ---------- Загрузка данных ---------- */

  const fetchPhotos = async () => {
    try {
      const { data, error } = await supabase
        .from("photos")
        .select("id, storage_path, caption, user_id, tags, description, tags_edited, profiles(username, passcode)")
        .order("created_at", { ascending: false });

      if (!error && data) {
        const photosWithURLs = await Promise.all(
          data.map(async (item) => {
            const { data: urlData } = await supabase.storage
              .from("event-photos")
              .createSignedUrl(item.storage_path, 86400);

            return {
              ...item,
              tags: item.tags || [],
              url: urlData?.signedUrl,
              uploader: item.profiles?.username,
              passcode: item.profiles?.passcode
            };
          })
        );

        setPhotos(photosWithURLs);
        return photosWithURLs;
      }
    } catch (err) {
      console.error("Error fetching photos: ", err);
    } finally {
      setLoadingPhotos(false);
    }
    return [];
  };

  const fetchAlbums = async () => {
    const { data, error } = await supabase
      .from("albums")
      .select("id, title, created_at, album_photos(photo_id, added_at)")
      .eq("user_id", session.user.id)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Ошибка загрузки альбомов:", error);
      return;
    }
    setAlbums(
      (data || []).map((a) => ({
        id: a.id,
        title: a.title,
        created_at: a.created_at,
        items: [...(a.album_photos || [])].sort((x, y) => new Date(y.added_at) - new Date(x.added_at))
      }))
    );
  };

  // Тариф, расход и лимиты. Возвращает свежие данные или null при ошибке.
  const fetchUsage = async () => {
    const { data, error } = await supabase.rpc("get_my_usage");
    if (error || !data) {
      console.error("Ошибка загрузки тарифа:", error);
      notify("Не удалось загрузить тариф. Обновите страницу.");
      return null;
    }
    const next = {
      plan: data.plan,
      aiUsed: data.ai_used,
      aiLimit: data.ai_limit,
      storageUsed: data.storage_used,
      storageLimit: data.storage_limit,
      albumLimit: data.album_limit
    };
    setUsage(next);
    return next;
  };

  useEffect(() => {
    fetchUsage();
    fetchPhotos();
    fetchAlbums();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- Альбомы: действия ---------- */

  const createAlbum = async (title, photoIds = []) => {
    const { data: album, error } = await supabase
      .from("albums")
      .insert([{ title, user_id: session.user.id }])
      .select("id, title, created_at")
      .single();

    if (error) {
      if (String(error.message).includes("ALBUM_LIMIT_REACHED")) {
        setCreatingAlbum(false);
        setUpgradeReason("albums");
        return null;
      }
      notify("Не удалось создать альбом: " + error.message);
      return null;
    }

    let items = [];
    if (photoIds.length > 0) {
      const rows = photoIds.map((photo_id) => ({ album_id: album.id, photo_id }));
      const { data: inserted, error: itemsError } = await supabase
        .from("album_photos")
        .insert(rows)
        .select("photo_id, added_at");
      if (itemsError) notify("Альбом создан, но фото добавить не удалось: " + itemsError.message);
      else items = inserted;
    }

    setAlbums((prev) => [{ ...album, items }, ...prev]);
    return album;
  };

  const togglePhotoInAlbum = async (album, photoId) => {
    const has = album.items.some((i) => i.photo_id === photoId);

    if (has) {
      const { error } = await supabase
        .from("album_photos")
        .delete()
        .eq("album_id", album.id)
        .eq("photo_id", photoId);
      if (error) {
        notify("Не удалось убрать фото из альбома: " + error.message);
        return;
      }
      setAlbums((prev) =>
        prev.map((a) =>
          a.id === album.id ? { ...a, items: a.items.filter((i) => i.photo_id !== photoId) } : a
        )
      );
    } else {
      const { data, error } = await supabase
        .from("album_photos")
        .insert([{ album_id: album.id, photo_id: photoId }])
        .select("photo_id, added_at")
        .single();
      if (error) {
        notify("Не удалось сохранить фото в альбом: " + error.message);
        return;
      }
      setAlbums((prev) =>
        prev.map((a) => (a.id === album.id ? { ...a, items: [data, ...a.items] } : a))
      );
    }
  };

  const addPhotosToAlbum = async (album, photoIds) => {
    if (photoIds.length === 0) return;
    const rows = photoIds.map((photo_id) => ({ album_id: album.id, photo_id }));
    const { data, error } = await supabase.from("album_photos").insert(rows).select("photo_id, added_at");
    if (error) {
      notify("Не удалось сохранить фото в альбом: " + error.message);
      return;
    }
    setAlbums((prev) => prev.map((a) => (a.id === album.id ? { ...a, items: [...data, ...a.items] } : a)));
  };

  const renameAlbum = async (album) => {
    const value = await askText({
      title: "Переименовать альбом",
      label: "Название",
      initial: album.title,
      confirmLabel: "Сохранить",
      maxLength: 80
    });
    if (value === null) return;
    const title = value.trim();
    if (!title || title === album.title) return;

    const { error } = await supabase.from("albums").update({ title }).eq("id", album.id);
    if (error) {
      notify("Не удалось переименовать: " + error.message);
      return;
    }
    setAlbums((prev) => prev.map((a) => (a.id === album.id ? { ...a, title } : a)));
  };

  const deleteAlbum = async (album) => {
    const ok = await askConfirm({
      title: `Удалить альбом «${album.title}»?`,
      text: "Сами фото останутся в галерее, удалится только альбом.",
      confirmLabel: "Удалить альбом",
      danger: true
    });
    if (!ok) return;

    const { error } = await supabase.from("albums").delete().eq("id", album.id);
    if (error) {
      notify("Не удалось удалить альбом: " + error.message);
      return;
    }
    setAlbums((prev) => prev.filter((a) => a.id !== album.id));
    setOpenAlbumId(null);
    setLightboxIndex(null);
  };

  const switchView = (next) => {
    setView(next);
    setOpenAlbumId(null);
    setLightboxIndex(null);
  };

  /* ---------- ИИ-теги ---------- */

  // Отправляет фото в ИИ и сохраняет теги и описание.
  // silent = true: не показывать alert (нужно для пакетной разметки)
  const analyzePhoto = async (photo, silent = false) => {
    setAnalyzingIds((prev) => [...prev, photo.id]);
    try {
      const imageBase64 = await makeSmallBase64(photo.url);
      const { data, error } = await supabase.functions.invoke("tag-photo", {
        body: { imageBase64 }
      });
      if (error) throw error;

      const tags = data?.tags || [];
      const description = data?.description || null;
      const noCharge = " Попытка не потрачена.";

      // Пустой ответ ИИ не должен стирать уже имеющиеся теги и тратить попытку
      if (tags.length === 0) {
        console.warn("tag-photo вернул пустой список тегов. Полный ответ функции:", data);
        const emptyError = new Error("ИИ не смог подобрать теги для этого фото. Попробуйте ещё раз." + noCharge);
        emptyError.retryable = true;
        throw emptyError;
      }

      // Попытка списывается на сервере, в функции tag-photo (и возвращается при неудаче).
      // Описание обновляем, только если ИИ его прислал, чтобы не стирать старое.
      const changes = description ? { tags, description } : { tags };

      // Сохраняем и проверяем, что запись в базе действительно изменилась
      const { data: saved, error: dbError } = await supabase
        .from("photos")
        .update(changes)
        .eq("id", photo.id)
        .select("id");
      if (dbError) throw dbError;
      if (!saved || saved.length === 0) {
        throw new Error("Теги не сохранились: нет доступа к этому фото.");
      }

      setPhotos((prev) => prev.map((p) => (p.id === photo.id ? { ...p, ...changes } : p)));
      fetchUsage(); // обновить счётчик оставшихся генераций
      return { ok: true };
    } catch (err) {
      console.error("Ошибка ИИ-разметки:", err);
      let msg = err.message;
      let retryable = Boolean(err.retryable);
      // Повторяем только «временные» ответы сервера. Обычная 500 значит ошибку в самой функции, её повтор не лечит.
      if ([502, 503, 504, 546].includes(err.context?.status)) retryable = true;
      if (/FunctionsFetchError|Failed to fetch|NetworkError/i.test(`${err.name} ${err.message}`)) retryable = true;
      try {
        const body = await err.context.json();
        msg = body.error || msg;
      } catch {}
      if (/timed out|timeout/i.test(String(msg))) {
        retryable = true;
        msg = "ИИ сейчас не отвечает. Попробуйте ещё раз чуть позже. Попытка не потрачена.";
      }
      if (String(msg).includes("AI_LIMIT_REACHED")) {
        setUsage((u) => u && { ...u, aiUsed: u.aiLimit });
        if (!silent) showAiLimit();
        return { ok: false, limit: true, msg };
      }
      if (!silent) notify("Ошибка ИИ: " + msg);
      return { ok: false, msg, retryable };
    } finally {
      setAnalyzingIds((prev) => prev.filter((id) => id !== photo.id));
    }
  };

  // Нажатие кнопки «Подобрать теги через ИИ» в окне просмотра
  const requestAnalysis = (photo) => {
    if (!usage) return;
    if (aiLeft <= 0) {
      showAiLimit();
      return;
    }
    analyzePhoto(photo);
  };

  const aiButtonLabel = (photo) => {
    const base = photo.tags.length > 0 ? "Подобрать теги заново" : "Подобрать теги через ИИ";
    if (!usage) return base;
    return aiLeft > 0 ? `${base} (осталось ${aiLeft} из ${usage.aiLimit})` : `${base} · лимит исчерпан`;
  };

  // Разметка списка фото по очереди, одно сообщение об ошибках в конце
  const runAnalysis = async (list) => {
    if (list.length === 0) return;

    let done = 0;
    let failed = 0;
    let lastMsg = "";
    let stopped = false;
    const queue = [...list];
    setBatchProgress({ done: 0, total: list.length });

    const worker = async () => {
      while (queue.length > 0 && !stopped) {
        const photo = queue.shift();

        // До 3 попыток: таймауты и пустые ответы ИИ часто проходят со второго раза
        let result;
        for (let attempt = 1; attempt <= 3; attempt++) {
          result = await analyzePhoto(photo, true);
          if (result.ok || result.limit || !result.retryable) break;
          await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
        }

        if (result.limit) {
          stopped = true; // лимит исчерпан
          showAiLimit();
          break;
        }
        if (!result.ok) {
          failed += 1;
          lastMsg = result.msg;
        }
        done += 1;
        setBatchProgress({ done, total: list.length });
      }
    };

    await Promise.all(Array.from({ length: Math.min(AI_PARALLEL, list.length) }, worker));
    setBatchProgress(null);

    if (failed > 0 && !stopped) {
      notify(`ИИ не смог разметить фото: ${failed} из ${list.length}. Их можно подобрать ещё раз кнопкой в окне просмотра. Причина: ${lastMsg}`);
    }
  };

  const oldPhotos = photos.filter(
    (p) => p.user_id === session.user.id && (!p.tags || p.tags.length === 0)
  );

  const analyzeOldPhotos = () => {
    if (!isPro) {
      setUpgradeReason("batch");
      return;
    }
    runAnalysis(oldPhotos);
  };

  const confirmLogout = async () => {
  const ok = await askConfirm({
    title: "Выйти из аккаунта?",
    text: "Чтобы вернуться, нужно будет войти снова.",
    confirmLabel: "Выйти",
    danger: true
  });
  if (ok) onLogout();
};

  const cancelSubscription = async () => {
    const ok = await askConfirm({
      title: `Отменить подписку ${PLANS[plan].name}?`,
      sections: [
        { tone: "keep", heading: "Останется", items: ["Все ваши фото и альбомы"] },
        {
          tone: "change",
          heading: "Изменится",
          items: [
            "Новые фото будут сжиматься",
            ...(isPro ? ["Пакетная загрузка и авто-теги отключатся"] : []),
            "ИИ-теги: только 3 разовые пробные генерации",
            "Место: 1 ГБ. Если занято больше, новые фото загрузить не получится",
            "Новые альбомы можно создавать, только пока их меньше 3"
          ]
        }
      ],
      confirmLabel: "Отменить подписку",
      cancelLabel: "Оставить",
      danger: true,
      emphasizeCancel: true
    });
    if (!ok) return;

    const { error } = await supabase.rpc("mock_set_plan", { p_plan: "free" });
    if (error) {
      notify(
        String(error.message).includes("PAYMENT_REQUIRED")
          ? "Отмена пока недоступна."
          : "Не удалось отменить подписку: " + error.message
      );
      return;
    }
    await fetchUsage();
    notify("Подписка отменена. Вы на тарифе Free.", "info");
  };

  // Вызывается окном оплаты после «успешного платежа»
  const changePlan = async (nextPlan) => {
    const { error } = await supabase.rpc("mock_set_plan", { p_plan: nextPlan });
    if (error) {
      return {
        ok: false,
        msg: String(error.message).includes("PAYMENT_REQUIRED")
          ? "Оплата пока недоступна."
          : "Не удалось сменить тариф: " + error.message
      };
    }
    await fetchUsage();
    return { ok: true };
  };

  const saveTags = async (photo, newTags) => {
    const { error } = await supabase
      .from("photos")
      .update({ tags: newTags, tags_edited: true })
      .eq("id", photo.id);

    if (error) {
      notify("Не удалось сохранить теги: " + error.message);
      return;
    }
    setPhotos((prev) =>
      prev.map((p) => (p.id === photo.id ? { ...p, tags: newTags, tags_edited: true } : p))
    );
  };

  const removeTag = (photo, tag) => {
    saveTags(photo, photo.tags.filter((t) => t !== tag));
  };

  const renameTag = async (photo, tag) => {
    const value = await askText({
      title: "Изменить тег",
      label: "Название тега",
      initial: tag,
      hint: "Оставьте поле пустым, чтобы удалить тег.",
      confirmLabel: "Сохранить",
      allowEmpty: true,
      maxLength: 40
    });
    if (value === null) return;
    const clean = value.trim().toLowerCase();
    if (clean === "") {
      saveTags(photo, photo.tags.filter((t) => t !== tag));
    } else {
      saveTags(photo, photo.tags.map((t) => (t === tag ? clean : t)));
    }
  };

  const addTag = async (photo) => {
    const value = await askText({
      title: "Новый тег",
      label: "Название тега",
      placeholder: "например: закат",
      confirmLabel: "Добавить",
      maxLength: 40
    });
    if (!value) return;
    const clean = value.trim().toLowerCase();
    if (!clean || photo.tags.includes(clean)) return;
    saveTags(photo, [...photo.tags, clean]);
  };

  /* ---------- Удаление фото ---------- */

  const handleDelete = async (photo) => {
    const ok = await askConfirm({
      title: "Удалить фото?",
      text: "Фото исчезнет из галереи и из всех альбомов. Отменить это нельзя.",
      confirmLabel: "Удалить",
      danger: true
    });
    if (!ok) return;

    const { data, error } = await supabase.from("photos").delete().eq("id", photo.id).select();

    if (error || !data || data.length === 0) {
      notify("Не удалось удалить фото. Можно удалять только свои фотографии.");
      return;
    }

    await supabase.storage.from("event-photos").remove([photo.storage_path]);
    fetchUsage(); // место освободилось

    setPhotos((prev) => prev.filter((p) => p.id !== photo.id));
    setLightboxIndex(null);
  };

  /* ---------- Окно просмотра ---------- */

  const handlePrev = useCallback(() => {
    setLightboxIndex((prev) => (prev > 0 ? prev - 1 : gridPhotos.length - 1));
  }, [gridPhotos.length]);

  const handleNext = useCallback(() => {
    setLightboxIndex((prev) => (prev < gridPhotos.length - 1 ? prev + 1 : 0));
  }, [gridPhotos.length]);

  const handleClose = useCallback(() => {
    setLightboxIndex(null);
  }, []);

  const modalOpen = creatingAlbum || pickerPhoto !== null || bulkIds !== null || upgradeReason !== null || dialog !== null;

  useEffect(() => {
    if (lightboxIndex === null || modalOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === "ArrowLeft") handlePrev();
      if (e.key === "ArrowRight") handleNext();
      if (e.key === "Escape") handleClose();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [lightboxIndex, modalOpen, handlePrev, handleNext, handleClose]);

  /* ---------- Загрузка файлов ---------- */

  const handleUpload = async (e) => {
    try {
      setUploading(true);
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;

      const MAX_SIZE_MB = 15;
      const MAX_SIZE_BYTES = MAX_SIZE_MB * 1024 * 1024;

      const filteredFiles = files.filter((file) => {
        const ext = file.name.split(".").pop().toLowerCase();
        const isJpg = file.type === "image/jpeg" || ext === "jpg" || ext === "jpeg";
        return isJpg && file.size <= MAX_SIZE_BYTES;
      });

      if (filteredFiles.length === 0) {
        notify(`Разрешены только файлы .jpg / .jpeg размером до ${MAX_SIZE_MB} МБ.`);
        return;
      }

      if (filteredFiles.length < files.length) {
        notify(`Некоторые файлы были пропущены (неверный формат или превышен лимит в ${MAX_SIZE_MB} МБ).`, "info");
      }

      // Свежие тариф и занятое место
      const current = await fetchUsage();
      if (!current) return;

      // Пакетная загрузка только в Pro
      const queue = current.plan === "pro" ? filteredFiles : filteredFiles.slice(0, 1);
      let used = current.storageUsed;
      let noRoom = false;
      const newIds = [];

      // По одному, чтобы точно считать место
      try {
        for (const [index, file] of queue.entries()) {
          const body = current.plan === "free" ? await compressImage(file) : file;
          if (used + body.size > current.storageLimit) {
            noRoom = true;
            continue; // следующий файл может быть меньше и поместиться
          }

          const fileExt = file.name.split(".").pop();
          const filePath = `${session.user.id}/${Date.now()}-${index}.${fileExt}`;
          const { error: storageError } = await supabase.storage
            .from("event-photos")
            .upload(filePath, body, { contentType: "image/jpeg" });
          if (storageError) throw storageError;

          const { data: inserted, error: dbError } = await supabase
            .from("photos")
            .insert([{ storage_path: filePath, caption: file.name, user_id: session.user.id }])
            .select("id")
            .single();
          if (dbError) {
            // Фото не зарегистрировано: убираем файл, чтобы он не занимал место
            await supabase.storage.from("event-photos").remove([filePath]);
            if (String(dbError.message).includes("STORAGE_LIMIT_REACHED")) {
              noRoom = true;
              continue;
            }
            throw dbError;
          }
          used += body.size;
          newIds.push(inserted.id);
        }
      } finally {
        // Даже если один из файлов упал с ошибкой, показываем уже загруженные
        const list = await fetchPhotos();
        await fetchUsage();

        // Pro: авто-теги в фоне. Free и Basic: кнопка «Подобрать теги через ИИ».
        if (current.plan === "pro" && newIds.length > 0) {
          runAnalysis(list.filter((p) => newIds.includes(p.id)));
        }
      }

      if (noRoom) {
        if (current.plan === "pro") {
          notify(`Не все фото загружены: не хватает места (лимит ${formatSize(current.storageLimit)}). Удалите ненужные.`);
        } else {
          setUpgradeReason("storage");
        }
      }
    } catch (err) {
      // Отказ политики Storage: возможно, место занято из другой вкладки
      const fresh = /row-level security/i.test(err.message) ? await fetchUsage() : null;
      if (fresh && fresh.storageUsed >= fresh.storageLimit) setUpgradeReason("storage");
      else notify(err.message);
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  /* ---------- Отрисовка ---------- */

  // Теги видны только в окне просмотра
  const renderTags = (photo) => {
    const isOwner = photo.user_id === session.user.id;
    const isAnalyzing = analyzingIds.includes(photo.id);

    return (
      <div className="tag-list">
        {isAnalyzing && <span className="analyzing-text">ИИ подбирает теги...</span>}

        {photo.tags.map((tag) => (
          <span className={`tag-chip ${isOwner ? "editable" : ""}`} key={tag}>
            <span
              className="tag-text"
              onClick={() => isOwner && renameTag(photo, tag)}
              title={isOwner ? "Нажмите, чтобы изменить" : ""}
            >
              {tag}
            </span>
            {isOwner && (
              <button
                className="tag-remove"
                onClick={() => removeTag(photo, tag)}
                aria-label={`Удалить тег ${tag}`}
              >
                &times;
              </button>
            )}
          </span>
        ))}

        {isOwner && !isAnalyzing && (
          <>
            <button className="tag-add-btn" onClick={() => addTag(photo)}>+ тег</button>
            <button className="tag-add-btn" onClick={() => requestAnalysis(photo)}>
              {aiButtonLabel(photo)}
            </button>
          </>
        )}
      </div>
    );
  };

  // Сетка в стиле Pinterest: колонки, фото в своих пропорциях
  // showSave: кнопка «В альбом» видна всегда, а не только при наведении
  const renderMasonry = (list, showSave = false) => (
    <section className="masonry">
      {list.map((photo, index) => (
        <div className={`masonry-item ${showSave ? "show-save" : ""}`} key={photo.id} onClick={() => setLightboxIndex(index)}>
          <img
            className="masonry-img"
            src={photo.url}
            alt={photo.description || photo.caption}
            loading="lazy"
          />
          <div className="masonry-hover">
            <button
              type="button"
              className="save-btn"
              onClick={(e) => {
                e.stopPropagation();
                setPickerPhoto(photo);
              }}
            >
              В альбом
            </button>
            <span className="masonry-uploader">
              {photo.uploader} {photo.passcode ? `(${photo.passcode})` : ""}
            </span>
          </div>
        </div>
      ))}
    </section>
  );

  const currentPhoto = lightboxIndex !== null ? gridPhotos[lightboxIndex] : null;
  const pickerPhotoLive = pickerPhoto ? photos.find((p) => p.id === pickerPhoto.id) || pickerPhoto : null;

  return (
    <div className="gallery-container">
      <header className="gallery-header">
        <div>
          <h1 className="gallery-title">Kept Photos</h1>
          <p className="gallery-user-username">
            Вход выполнен как: <strong>{profile?.username}</strong>
          </p>
        </div>

        <div className="header-actions">
          {usage && (
            <>
              <StorageMeter used={usage.storageUsed} limit={usage.storageLimit} />
              <span
                className="usage-info"
                title={plan === "free" ? "Разовые пробные ИИ-генерации" : "ИИ-генерации в этом месяце"}
              >
                ИИ-теги: {aiLeft} из {usage.aiLimit}
              </span>
              <span className={`plan-badge ${plan !== "free" ? "paid" : ""}`}>{PLANS[plan].name}</span>
              <button className="upgrade-btn" onClick={() => setUpgradeReason("manual")}>
                Тарифы
              </button>
              {plan !== "free" && (
                <button className="cancel-plan-btn" onClick={cancelSubscription}>
                  Отменить подписку
                </button>
              )}
            </>
          )}
          {onLogout && (
            <button onClick={confirmLogout} className="logout-btn">
  Выйти
</button>
          )}
        </div>
      </header>

      {/* Вкладки */}
      <nav className="tabs" role="tablist">
        <button
          role="tab"
          aria-selected={view === "photos"}
          className={`tab ${view === "photos" ? "active" : ""}`}
          onClick={() => switchView("photos")}
        >
          Загруженные
        </button>
        <button
          role="tab"
          aria-selected={view === "albums"}
          className={`tab ${view === "albums" ? "active" : ""}`}
          onClick={() => switchView("albums")}
        >
          Альбомы
        </button>
      </nav>

      {/* ===== Вкладка «Загруженные» ===== */}
      {view === "photos" && (
        <>
          <div className="toolbar">
            <input
              className="search-input"
              type="search"
              placeholder="Поиск по тегам и названию фото"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setLightboxIndex(null);
              }}
            />

            <label className={`red-btn ${uploading || !usage ? "disabled" : ""}`}>
              {uploading ? "Загрузка..." : "+ Загрузить"}
              <input
                type="file"
                accept="image/jpeg, .jpg, .jpeg"
                multiple={isPro}
                onChange={handleUpload}
                disabled={uploading || !usage}
                style={{ display: "none" }}
              />
            </label>
          </div>

          {usage && oldPhotos.length > 0 && (
            <button className="batch-btn" onClick={analyzeOldPhotos} disabled={batchProgress !== null}>
              Подобрать теги для ваших фото без тегов ({oldPhotos.length}){!isPro ? " · Pro" : ""}
            </button>
          )}

          {batchProgress && (
            <p className="batch-progress" role="status">
              ИИ подбирает теги: {batchProgress.done} из {batchProgress.total}...
            </p>
          )}

          {search.trim() && visiblePhotos.length > 0 && (
            <div className="search-results">
              <span>Найдено: {visiblePhotos.length}</span>
              <button
                type="button"
                className="pill-btn"
                onClick={() => setBulkIds(visiblePhotos.map((p) => p.id))}
              >
                {visiblePhotos.length > 1 ? "Добавить все в альбом" : "Добавить в альбом"}
              </button>
            </div>
          )}

          {renderMasonry(visiblePhotos, Boolean(search.trim()))}

          {photos.length === 0 && !loadingPhotos && (
            <p className="empty-gallery">Пока нет ни одной фотографии. Нажмите «+ Загрузить».</p>
          )}

          {photos.length > 0 && visiblePhotos.length === 0 && (
            <p className="empty-gallery">По запросу «{search}» ничего не найдено</p>
          )}
        </>
      )}

      {/* ===== Вкладка «Альбомы»: список ===== */}
      {view === "albums" && !openAlbum && (
        <>
          <div className="toolbar">
            <input
              className="search-input"
              type="search"
              placeholder="Поиск по альбомам"
              value={albumSearch}
              onChange={(e) => setAlbumSearch(e.target.value)}
            />
            <button
              className="red-btn"
              onClick={() =>
                albumsFull
                  ? setUpgradeReason("albums")
                  : setCreatingAlbum(true)
              }
            >
              Создать альбом
            </button>
          </div>

          {albumLimit !== null && (
            <p className="album-quota">
              Альбомов: {albums.length} из {albumLimit} (тариф Free)
            </p>
          )}

          <section className="album-grid">
            {visibleAlbums.map((a) => (
              <button key={a.id} className="album-card" onClick={() => setOpenAlbumId(a.id)}>
                <AlbumCover photos={a.photos.slice(0, 3)} />
                <span className="album-title">{a.title}</span>
                <span className="album-meta">
                  {a.photos.length} фото &nbsp; {formatDate(a.created_at)}
                </span>
              </button>
            ))}
          </section>

          {albums.length === 0 && (
            <p className="empty-gallery">Альбомов пока нет. Нажмите «Создать альбом».</p>
          )}
          {albums.length > 0 && visibleAlbums.length === 0 && (
            <p className="empty-gallery">По запросу «{albumSearch}» альбомов не найдено</p>
          )}
        </>
      )}

      {/* ===== Вкладка «Альбомы»: открытый альбом ===== */}
      {view === "albums" && openAlbum && (
        <>
          <div className="album-head">
            <button className="pill-btn" onClick={() => setOpenAlbumId(null)}>
              &larr; Все альбомы
            </button>
            <div className="album-head-title">
              <h2>{openAlbum.title}</h2>
              <span className="muted">{openAlbum.photos.length} фото</span>
            </div>
            <div className="album-head-actions">
              <button className="pill-btn" onClick={() => renameAlbum(openAlbum)}>Переименовать</button>
              <button className="pill-btn danger-outline" onClick={() => deleteAlbum(openAlbum)}>
                Удалить альбом
              </button>
            </div>
          </div>

          {renderMasonry(openAlbum.photos)}

          {openAlbum.photos.length === 0 && (
            <p className="empty-gallery">
              В альбоме пока нет фото. Откройте «Загруженные» и нажмите «В альбом» на любом фото.
            </p>
          )}
        </>
      )}

      {loadingPhotos && <p className="loading-text">Загрузка фотографий...</p>}

      {/* Окно просмотра */}
      {currentPhoto && (
        <div className="lightbox-backdrop" onClick={handleClose}>
          <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
            <button className="lightbox-close-btn" onClick={handleClose} aria-label="Закрыть">
              &times;
            </button>

            {gridPhotos.length > 1 && (
              <>
                <button className="lightbox-nav-btn prev" onClick={handlePrev} aria-label="Предыдущее фото">
                  &#10094;
                </button>
                <button className="lightbox-nav-btn next" onClick={handleNext} aria-label="Следующее фото">
                  &#10095;
                </button>
              </>
            )}

            <div className="lightbox-stage">
              {/* Полоса над фото: название файла слева, корзина справа */}
              <div className="lightbox-topbar">
                <span className="lightbox-filename" title={currentPhoto.caption}>
                  {currentPhoto.caption}
                </span>

                {currentPhoto.user_id === session.user.id && (
                  <button
                    className="lightbox-trash-btn"
                    onClick={() => handleDelete(currentPhoto)}
                    aria-label="Удалить фото"
                    title="Удалить фото"
                  >
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 6h18" />
                      <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
                      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                      <path d="M10 11v6M14 11v6" />
                    </svg>
                  </button>
                )}
              </div>

              <img
                className="lightbox-img"
                src={currentPhoto.url}
                alt={currentPhoto.description || currentPhoto.caption}
              />
            </div>

            <div className="lightbox-details">
              <span className="lightbox-counter">
                {lightboxIndex + 1} / {gridPhotos.length}
              </span>
              {currentPhoto.description && (
                <span className="lightbox-description">{currentPhoto.description}</span>
              )}
              {renderTags(currentPhoto)}

              <div className="tag-list">
                <button className="lightbox-action-btn" onClick={() => setPickerPhoto(currentPhoto)}>
                  В альбом
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Окна */}
      {creatingAlbum && (
        <CreateAlbumModal
          photos={photos}
          onCreate={createAlbum}
          onClose={() => setCreatingAlbum(false)}
        />
      )}

      {(pickerPhotoLive || bulkIds) && (
        <AlbumPickerModal
          photoIds={bulkIds || [pickerPhotoLive.id]}
          albums={albumsResolved}
          onToggle={togglePhotoInAlbum}
          onAddMany={addPhotosToAlbum}
          onCreate={createAlbum}
          onClose={() => {
            setPickerPhoto(null);
            setBulkIds(null);
          }}
        />
      )}

      {upgradeReason && usage && (
        <UpgradeModal
          reason={upgradeReason}
          usage={usage}
          onPay={changePlan}
          onClose={() => setUpgradeReason(null)}
        />
      )}

      {dialog && dialog.kind === "confirm" && (
        <ConfirmDialog
          {...dialog}
          onDone={(value) => {
            dialog.resolve(value);
            setDialog(null);
          }}
        />
      )}

      {dialog && dialog.kind === "prompt" && (
        <PromptDialog
          {...dialog}
          onDone={(value) => {
            dialog.resolve(value);
            setDialog(null);
          }}
        />
      )}

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.type}`} role={t.type === "error" ? "alert" : "status"}>
            <span>{t.message}</span>
            <button
              type="button"
              className="toast-close"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              aria-label="Закрыть"
            >
              &times;
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}