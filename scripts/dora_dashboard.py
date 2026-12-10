"""4 дашборда DORA (по одному на метрику) на основе файлов из data/, которые делает dora.py.

Два способа запуска:
    streamlit run scripts/dora_dashboard.py     # 4 вкладки в браузере
    python scripts/dora_dashboard.py            # сохранит 4 PNG в docs/img/ (для скриншотов в Wiki)
"""
import os

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import pandas as pd  # noqa: E402

DATA = "data"
IMG = os.path.join("docs", "img")


def read(name, date_cols=()):
    path = os.path.join(DATA, name)
    if not os.path.exists(path):
        return pd.DataFrame()
    df = pd.read_csv(path)
    for c in date_cols:
        if c in df:
            df[c] = pd.to_datetime(df[c], utc=True)
    return df


def empty_fig(title):
    fig, ax = plt.subplots(figsize=(8, 4))
    ax.text(0.5, 0.5, "Нет данных", ha="center", va="center", fontsize=14)
    ax.set_title(title)
    ax.axis("off")
    return fig


def fig_frequency(dep):
    title = "1. Частота развёртываний (в неделю)"
    if dep.empty:
        return empty_fig(title)
    s = dep.set_index("deployed_at").resample("W").size()
    fig, ax = plt.subplots(figsize=(8, 4))
    ax.bar(s.index.strftime("%d.%m"), s.values, color="#2F5597")
    ax.set_title(title)
    ax.set_xlabel("Неделя (конец)")
    ax.set_ylabel("Развёртываний")
    return fig


def fig_lead(lead):
    title = "2. Время от коммита до развёртывания (минуты)"
    if lead.empty:
        return empty_fig(title)
    lead = lead.copy()
    lead["minutes"] = lead["lead_hours"] * 60
    med = lead["minutes"].median()
    fig, ax = plt.subplots(figsize=(8, 4))
    if len(lead) > 20:  # много коммитов: показываем медиану по неделям
        w = lead.set_index("deployed_at")["minutes"].resample("W").median().dropna()
        ax.plot(w.index.strftime("%d.%m"), w.values, marker="o", color="#548235")
        ax.set_xlabel("Неделя (конец)")
    else:
        ax.bar(lead["pr"].astype(str), lead["minutes"], color="#548235")
        ax.set_xlabel("Коммит")
    ax.axhline(med, color="red", linestyle="--", label=f"Медиана: {med:.1f} мин")
    ax.set_title(title)
    ax.set_ylabel("Минуты")
    ax.legend()
    return fig


def fig_failure(dep):
    title = "3. Доля неудачных изменений (%)"
    if dep.empty:
        return empty_fig(title)
    g = dep.set_index("deployed_at")["failed"].astype(float).resample("W").mean() * 100
    fig, ax = plt.subplots(figsize=(8, 4))
    ax.plot(g.index.strftime("%d.%m"), g.values, marker="o", color="#C00000")
    total = dep["failed"].mean() * 100
    ax.axhline(total, color="gray", linestyle="--", label=f"Всего: {total:.1f}%")
    ax.set_title(title)
    ax.set_xlabel("Неделя (конец)")
    ax.set_ylabel("%")
    ax.set_ylim(bottom=0)
    ax.legend()
    return fig


def fig_mttr(inc):
    title = "4. Время восстановления (часы)"
    if inc.empty:
        return empty_fig(title)
    fig, ax = plt.subplots(figsize=(8, 4))
    ax.bar(inc["incident"].astype(str), inc["mttr_hours"], color="#BF8F00")
    avg = inc["mttr_hours"].mean()
    ax.axhline(avg, color="red", linestyle="--", label=f"Среднее: {avg:.1f} ч")
    ax.set_title(title)
    ax.set_xlabel("Инцидент")
    ax.set_ylabel("Часы")
    ax.legend()
    return fig


def build():
    dep = read("deployments.csv", ("deployed_at", "restored_at"))
    lead = read("lead_time.csv", ("first_commit", "merged_at", "deployed_at"))
    inc = read("incidents_calc.csv", ("opened", "restored"))
    return [
        ("Частота развёртываний", "dora_1_frequency.png", fig_frequency(dep)),
        ("Lead time", "dora_2_lead_time.png", fig_lead(lead)),
        ("Неудачные изменения", "dora_3_failure_rate.png", fig_failure(dep)),
        ("Время восстановления", "dora_4_mttr.png", fig_mttr(inc)),
    ]


def in_streamlit():
    try:
        from streamlit.runtime.scriptrunner import get_script_run_ctx

        return get_script_run_ctx() is not None
    except Exception:  # noqa: BLE001
        return False


if in_streamlit():
    import streamlit as st

    st.set_page_config(page_title="DORA", layout="wide")
    st.title("DORA: 4 метрики")
    summary = os.path.join(DATA, "dora_summary.json")
    if os.path.exists(summary):
        st.json(pd.read_json(summary, typ="series").to_dict())
    figs = build()
    tabs = st.tabs([f[0] for f in figs])
    for tab, (_, _, fig) in zip(tabs, figs):
        with tab:
            st.pyplot(fig)
elif __name__ == "__main__":
    os.makedirs(IMG, exist_ok=True)
    for _, fname, fig in build():
        fig.savefig(os.path.join(IMG, fname), dpi=130, bbox_inches="tight")
        print("сохранено:", os.path.join(IMG, fname))
