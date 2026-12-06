# Kept Photos — Сыртқы тәуелділіктер картасы

```mermaid
flowchart LR
    KP[Kept Photos / React] --> SB[Supabase: Auth, Postgres, Storage, Edge Functions, RPC]
    KP --> GM[Google Gemini API / GEMINI_API_KEY_2]
    KP --> PM[Тариф пен төлем контуры: app_settings, payment_mode, mock_set_plan]
```

| Сыртқы тәуелділік | Не керек | Жауапты / көз | Растау күні (жорамал) | Нені бөгейді | Істен шықса, қосалқы жоспар |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Supabase (Auth, Postgres, Storage, Edge Functions, RPC)** | Жұмыс істейтін жоба, `photos`, `albums`, `album_photos`, `profiles`, `app_settings` кестелері, `event-photos` бакеті, RLS, RPC және `tag-photo` | Supabase платформасы / жоба иесі | 2-апта | Кіру, файл сақтау, серверлік лимиттер, тариф/төлем және `tag-photo` | Бөлек сынақ Supabase жобасын қолданып, миграция, саясаттар мен RPC-ті қайта тексеру |
| **Google Gemini API** | `GEMINI_API_KEY_2` кілті, `gemini-3.5-flash-lite` моделі (немесе `GEMINI_MODEL` арқылы) және `{"tags": [...]}` JSON жауабы | Google Gemini API / жоба иесі | 6-апта | `tag-photo` арқылы ИИ-тег қоюды және `Pro` топтап белгілеуді | 25 сек күту шегіне, қайта сұрауға (1 сек және 1,5 сек), қатеде әрекетті қайтаруға, ескі тегті сақтауға және тегті қолмен түзетуге сүйену |
| **Тариф пен төлем контуры (`app_settings` / `payment_mode` / `mock_set_plan`)** | `app_settings` мәндері және тариф қосу/өшіру сценарийі | Жоба иесі (жеке формат) | 8-апта | `Free`, `Basic`, `Pro` арасында ауысуды және альбом/орын/ИИ лимиттерін тексеруді | Сыртқы төлем жүйесін қоспай, `payment_mode` мен `mock_set_plan` арқылы лимиттерді толық тексеру |
