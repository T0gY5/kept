import { useState } from "react";
import { supabase } from "../supabaseClient";
import "./SetUsername.css";

const translate = (msg) => {
  if (/invalid login credentials/i.test(msg)) return "Неверная почта или пароль.";
  if (/already (been )?registered|already exists/i.test(msg)) return "Эта почта уже зарегистрирована.";
  if (/email not confirmed/i.test(msg)) return "Сначала подтвердите почту по ссылке из письма.";
  return msg;
};

// Вход и регистрация. Если передан session, это старый анонимный аккаунт:
// к нему привязываются почта и пароль, id и все фото остаются прежними.
export default function AuthScreen({ session }) {
  const upgrading = Boolean(session);
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const creating = upgrading || mode === "register";

  const upgrade = async (cleanEmail) => {
    // Supabase разрешает задать пароль только после того, как почта привязана
    if (session.user.email !== cleanEmail) {
      const { data, error } = await supabase.auth.updateUser({ email: cleanEmail });
      if (error) throw error;
      if (data.user?.email !== cleanEmail) {
        throw new Error("Подтвердите почту по ссылке из письма, затем нажмите кнопку ещё раз.");
      }
    }
    const { error } = await supabase.auth.updateUser({ password, data: { has_password: true } });
    if (error) throw error;
    await supabase.auth.refreshSession();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();

    if (password.length < 6) {
      setError("Пароль должен быть не короче 6 символов.");
      return;
    }
    if (creating && password !== repeat) {
      setError("Пароли не совпадают.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      if (upgrading) {
        await upgrade(cleanEmail);
      } else if (mode === "register") {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: { data: { has_password: true } }
        });
        if (error) throw error;
        if (!data.session) setError("Мы отправили письмо. Подтвердите почту и войдите.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
        if (error) throw error;
      }
    } catch (err) {
      setError(translate(err.message));
    } finally {
      setLoading(false);
    }
  };

  const title = upgrading ? "Защитите аккаунт" : mode === "register" ? "Регистрация" : "Вход";
  const button = upgrading ? "Сохранить" : mode === "register" ? "Создать аккаунт" : "Войти";

  return (
    <main className="setUsername-container">
      <h1>Фотогалерея</h1>
      <h2>{title}</h2>
      {upgrading && (
        <p className="setUsername-message">
          Задайте почту и пароль. Ваши фото и альбомы сохранятся.
        </p>
      )}

      <form className="setUsername-form" onSubmit={handleSubmit}>
        <input
          className="setUsername-input"
          type="email"
          value={email}
          placeholder="Почта"
          autoComplete="email"
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <input
          className="setUsername-input"
          type="password"
          value={password}
          placeholder="Пароль (от 6 символов)"
          autoComplete={creating ? "new-password" : "current-password"}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        {creating && (
          <input
            className="setUsername-input"
            type="password"
            value={repeat}
            placeholder="Повторите пароль"
            autoComplete="new-password"
            onChange={(e) => setRepeat(e.target.value)}
            required
          />
        )}
        <button className="setUsername-btn" type="submit" disabled={loading}>
          {loading ? "Подождите..." : button}
        </button>
      </form>

      {error && <p className="error-message" role="alert">{error}</p>}

      {!upgrading && (
        <button
          type="button"
          className="auth-switch"
          onClick={() => {
            setMode(mode === "login" ? "register" : "login");
            setError("");
          }}
        >
          {mode === "login" ? "Нет аккаунта? Зарегистрироваться" : "Уже есть аккаунт? Войти"}
        </button>
      )}
    </main>
  );
}