# Kept Photos — Сыртқы тәуелділіктер картасы

```mermaid
flowchart LR
    KP[Kept Photos / React] --> SB[Supabase: Auth, Postgres, Storage, Edge Functions, RPC]
    KP --> GM[Google Gemini API / GEMINI_API_KEY_2]
    KP --> PM[Тариф пен төлем контуры: app_settings, payment_mode, mock_set_plan]
```

| Сыртқы тәуелділік | Не керек | Жауапты / көз | Растау күні (жорамал) | Нені бөгейді | Істен шықса, қосалқы жоспар |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Supabase** (Auth, Postgres, Storage, Edge Functions, RPC) | Жұмыс істейтін жоба; `photos`, `albums`, `album_photos`, `profiles`, `app_settings` кестелері; `event-photos` бакеті; RLS, RPC және `tag-photo` | Supabase платформасы / жоба иесі | 2-апта | Кіруді, файл сақтауды, серверлік лимиттерді, тарифті және `tag-photo` функциясын | Бөлек сынақ Supabase жобасын ашып, миграцияны, саясаттарды және RPC-ті қайта тексеремін |
| **Google Gemini API** | `GEMINI_API_KEY_2` кілті; `gemini-3.5-flash-lite` моделі (немесе `GEMINI_MODEL` арқылы); жауап `{"tags": [...]}` JSON түрінде | Google Gemini API / жоба иесі | 6-апта | ИИ-тег қоюды және `Pro` тарифіндегі автотегтерді | 25 сек күту шегі, қайта сұрау (1 сек және 1,5 сек), қате болса ИИ-әрекетті қайтару, ескі тегтер сақталады, тегті қолмен түзетуге болады |
| **Тариф пен төлем контуры** (`app_settings`, `payment_mode`, `mock_set_plan`) | `app_settings` мәндері және тарифті қосу/өшіру сценарийі | Жоба иесі | 8-апта | `Free`, `Basic`, `Pro` арасында ауысуды және альбом/орын/ИИ лимиттерін тексеруді | Сыртқы төлем жүйесінсіз-ақ `payment_mode` пен `mock_set_plan` арқылы лимиттерді толық тексеруге болады |
