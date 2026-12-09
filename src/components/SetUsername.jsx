import { useState } from "react";
import { supabase } from "../supabaseClient";
import "./SetUsername.css";

export default function SetUsername({ session, onProfileCreated }) {
  const [username, setUsername] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanName = username.trim();
    if (!cleanName) return;

    setLoading(true);
    setError("");

    const { data, error } = await supabase
      .from("profiles")
      .insert({ id: session.user.id, username: cleanName })
      .select("username")
      .single();

    setLoading(false);
    if (error) {
      setError(error.code === "23505" ? "Это имя уже занято. Выберите другое." : error.message);
      return;
    }
    onProfileCreated(data);
  };

  return (
    <main className="setUsername-container">
      <h1>Фотогалерея</h1>
      <h2>Добро пожаловать!</h2>
      <p className="setUsername-message">Как вас называть в галерее?</p>

      <form className="setUsername-form" onSubmit={handleSubmit}>
        <input
          className="setUsername-input"
          type="text"
          value={username}
          placeholder="Имя пользователя"
          maxLength={20}
          onChange={(e) => setUsername(e.target.value)}
          required
        />
        <button className="setUsername-btn" type="submit" disabled={loading}>
          {loading ? "Сохраняем..." : "Продолжить"}
        </button>
      </form>

      {error && <p className="error-message" role="alert">{error}</p>}
    </main>
  );
}