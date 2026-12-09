import { useState, useEffect, useCallback } from "react";
import { supabase } from "./supabaseClient";

import AuthScreen from "./components/AuthScreen";
import SetUsername from "./components/SetUsername";
import Gallery from "./components/Gallery";

import "./App.css";

export default function App() {
  const [session, setSession] = useState(undefined); // undefined = ещё проверяем
  const [account, setAccount] = useState(null); // { userId, profile, error }

  useEffect(() => {
    // Колбэк НЕ async и без запросов к Supabase: иначе клиент может зависнуть
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });
    return () => subscription.unsubscribe();
  }, []);

  const userId = session?.user.id;

  const loadProfile = useCallback(async (id) => {
    const { data, error } = await supabase
      .from("profiles")
      .select("username")
      .eq("id", id)
      .maybeSingle();
    if (error) console.error("Ошибка загрузки профиля:", error);
    setAccount({ userId: id, profile: data || null, error: Boolean(error) });
  }, []);

  useEffect(() => {
    if (userId) loadProfile(userId);
    else setAccount(null);
  }, [userId, loadProfile]);

  const handleLogout = async () => {
    const { error } = await supabase.auth.signOut();
    if (error) console.error("Ошибка выхода:", error);
  };

  const loadingScreen = (
    <div className="loading-screen">
      <div className="spinner"></div>
      <p>Подождите...</p>
    </div>
  );

  if (session === undefined) return loadingScreen;
  if (!session) return <AuthScreen />;
  if (account?.userId !== userId) return loadingScreen;

  if (account.error) {
    return (
      <div className="loading-screen">
        <p>Не удалось загрузить профиль.</p>
        <button onClick={() => window.location.reload()}>Обновить</button>
      </div>
    );
  }

  // Старый аккаунт без почты и пароля
  if (!session.user.user_metadata?.has_password) return <AuthScreen session={session} />;

  if (!account.profile) {
    return (
      <SetUsername
        session={session}
        onProfileCreated={(profile) => setAccount({ userId, profile, error: false })}
      />
    );
  }

  return <Gallery session={session} profile={account.profile} onLogout={handleLogout} />;
}