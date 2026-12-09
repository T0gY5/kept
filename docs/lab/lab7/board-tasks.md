# Kept Photos — Тәуекелді азайту шаралары (тақтаға арналған задачалар)

**Күні:** 2026-12-09
**Репозиторий:** `T0gY5/kept`
**Иесі (барлық задачада):** Рамазанқызы Тоғжан (@T0gY5)
**Белгі (label):** `RISK`, сонымен қатар `risk-reserve` (резерв есептегіші үшін)

Төменде 4 Issue мәтіні. Әр Issue-ді GitHub-та жаңадан жасап, Assignee ретінде `@T0gY5` тағайындаймын. GitHub Issue-де жеке «due date» өрісі жоқ. Сондықтан мерзімді Milestone-ға (Due date) немесе Projects-тегі «Target date» өрісіне қоямын. Мерзімді Issue мәтінінде де жазамын.

## Жиынтық

| Issue | Атауы | Иесі | Мерзім | Тәуекелдер / проблемдер | Резервтен сағат |
| :--- | :--- | :--- | :--- | :--- | ---: |
| KP-16 | `tag-photo` қауіпсіздігін күшейту | @T0gY5 | 2026-12-16 | I-01, I-02, I-03, R-06, R-07, T-02, T-04, T-06, T-08, T-11 | 7 |
| KP-17 | Деректер құпиялығын және SQL-ді тазалау | @T0gY5 | 2026-12-16 (тексеру: 2026-12-11) | I-04, I-05, I-09, I-10, R-01, R-04, R-05, T-07, T-10, T-13 | 8 |
| KP-18 | Trivy және gitleaks: іске қосу және CI | @T0gY5 | 2026-12-10 (іске қосу), 2026-12-23 (CI) | I-07, R-02, R-17, T-14 | 4 |
| KP-19 | Дербес деректер: келісім, саясат, аккаунтты өшіру | @T0gY5 | 2026-12-30 | I-06, I-08, R-08, R-09, R-10, T-09 | 10 |

Сағаттар — менің бағалауым (A-02). Жиыны: 29 сағат. Бұл тәуекел резервінің (32,65 сағ) ішінде. Артығын басқарушылық резервтен аламын, тек Issue-де жазбаша негіздемемен.

---

## KP-16: `tag-photo` қауіпсіздігін күшейту

**Белгі:** RISK, risk-reserve
**Иесі:** @T0gY5
**Мерзім:** 2026-12-16
**Байланысты:** KP-14 (ашық), I-01, I-02, I-03, R-06, R-07, STRIDE T-02, T-04, T-06, T-08, T-11

**Не істеймін:**
`tag-photo` Edge Function-ында төрт жөндеу жасаймын.

**Қабылдау критерийлері:**
- [ ] `Access-Control-Allow-Origin` `*` емес. Тек менің домендерімнің тізімі қалады.
- [ ] `imageBase64` өлшемі 1,5 МБ-тан артық болса, функция 400 қайтарады және ИИ-есептегіш жұмсалмайды (тексеру `consume_ai_generation` алдында жасалады). JPEG емес деректер де 400 алады.
- [ ] 500 жауабының денесінде тек жалпы мәтін бар (мысалы `{"error":"AI_FAILED"}`). Толық қате тек `console.error` ішінде.
- [ ] Әр шақыруда `user_id`, күй (`ok`, `limit`, `error`) және уақыт Edge Function логына жазылады. Фото жазылмайды.
- [ ] Клиент жауап мәтініне емес, статус кодына сүйенетіні тексерілді (502, 503, 504, 546 қайталау ережесі өзгермеді).
- [ ] KP-14 тесттері (401, 429, 500) қайта өтті. Сәтсіз ИИ-шақыруда әрекет қайтарылады.

---

## KP-17: Деректер құпиялығын және SQL-ді тазалау

**Белгі:** RISK, risk-reserve
**Иесі:** @T0gY5
**Мерзім:** 2026-12-16. Базаны тексеру — 2026-12-11.
**Байланысты:** KP-12 (ашық), I-04, I-05, I-09, I-10, R-01, R-04, R-05, STRIDE T-07, T-10, T-13

**Не істеймін:**
Базадағы саясаттарды тексеріп, ескі саясатты өшіремін, қауіпті SQL-ді тазалаймын, төлем режимін релиз алдындағы тексеру тізіміне қосамын.

**Тексеру сұрауы (Supabase SQL Editor):**

```sql
select schemaname, tablename, policyname, permissive, cmd, qual
from pg_policies
where tablename in ('photos','albums','album_photos','profiles')
   or (schemaname = 'storage' and tablename = 'objects')
order by schemaname, tablename, policyname;
```

**Қабылдау критерийлері:**
- [x] Сұрау нәтижесінде «Public photos are viewable by everyone.» саясаты жоқ (2026-12-09 тексерілді).
- [ ] `profiles_read` (SELECT, `true`) шектелді: қолданушы тек өз профилін оқиды (I-09). Басқа қолданушы аты керек болса, тек қажетті баған view арқылы беріледі.
- [ ] Қайталанатын permissive саясаттар өшірілді: әр кестеде бір permissive және бір restrictive қалды (I-10).
- [ ] `photos`, `albums`, `album_photos` және `storage.objects` үшін restrictive саясат (`photos_private`, `albums_private`, `album_photos_private`, `files_private`) бар.
- [ ] Екінші қолданушы аккаунтымен басқа адамның фотосын, альбомын және файлын ашу тесті өтті (0 нәтиже).
- [ ] `drop table ... cascade` бар SQL файлдары `archive/` папкасына көшірілді және бірінші жолында ескерту бар, немесе `drop` жолы алынды. `grep -ri "drop table" --include=*.sql .` негізгі скрипттерде нәтиже бермейді.
- [ ] `plan_storage_limit` ішіндегі Pro әдепкі мәні 102400 МБ, SQL түсініктемесі «100 ГБ».
- [ ] Релиз тексеру тізіміне «`payment_mode` ≠ `mock`» тармағы қосылды. Нақты режимде тарифті тек сервер (service_role, төлем расталғаннан кейін) ауыстырады, `mock_set_plan` функциясынан `authenticated` құқығы алынады.
- [ ] Сыртқы тексеруші өзгерісті қарады, пікірі осы Issue-де (R-15).

| schemaname | tablename    | policyname                         | permissive  | cmd    | qual                                                                                                                                                                                                                                      |
| ---------- | ------------ | ---------------------------------- | ----------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| public     | album_photos | album_photos_delete                | PERMISSIVE  | DELETE | (EXISTS ( SELECT 1<br>   FROM albums a<br>  WHERE ((a.id = album_photos.album_id) AND (a.user_id = auth.uid()))))                                                                                                                         |
| public     | album_photos | album_photos_insert                | PERMISSIVE  | INSERT | null                                                                                                                                                                                                                                      |
| public     | album_photos | album_photos_own                   | PERMISSIVE  | ALL    | ((EXISTS ( SELECT 1<br>   FROM albums a<br>  WHERE ((a.id = album_photos.album_id) AND (a.user_id = auth.uid())))) AND (EXISTS ( SELECT 1<br>   FROM photos p<br>  WHERE ((p.id = album_photos.photo_id) AND (p.user_id = auth.uid()))))) |
| public     | album_photos | album_photos_private               | RESTRICTIVE | ALL    | ((EXISTS ( SELECT 1<br>   FROM albums a<br>  WHERE ((a.id = album_photos.album_id) AND (a.user_id = auth.uid())))) AND (EXISTS ( SELECT 1<br>   FROM photos p<br>  WHERE ((p.id = album_photos.photo_id) AND (p.user_id = auth.uid()))))) |
| public     | album_photos | album_photos_select                | PERMISSIVE  | SELECT | (EXISTS ( SELECT 1<br>   FROM albums a<br>  WHERE ((a.id = album_photos.album_id) AND (a.user_id = auth.uid()))))                                                                                                                         |
| public     | albums       | albums_delete                      | PERMISSIVE  | DELETE | (user_id = auth.uid())                                                                                                                                                                                                                    |
| public     | albums       | albums_insert                      | PERMISSIVE  | INSERT | null                                                                                                                                                                                                                                      |
| public     | albums       | albums_own                         | PERMISSIVE  | ALL    | (user_id = auth.uid())                                                                                                                                                                                                                    |
| public     | albums       | albums_private                     | RESTRICTIVE | ALL    | (user_id = auth.uid())                                                                                                                                                                                                                    |
| public     | albums       | albums_select                      | PERMISSIVE  | SELECT | (user_id = auth.uid())                                                                                                                                                                                                                    |
| public     | albums       | albums_update                      | PERMISSIVE  | UPDATE | (user_id = auth.uid())                                                                                                                                                                                                                    |
| public     | photos       | Owner can delete own photos        | PERMISSIVE  | DELETE | (auth.uid() = user_id)                                                                                                                                                                                                                    |
| public     | photos       | Owner can update own photos        | PERMISSIVE  | UPDATE | (auth.uid() = user_id)                                                                                                                                                                                                                    |
| public     | photos       | Users can insert their own photos. | PERMISSIVE  | INSERT | null                                                                                                                                                                                                                                      |
| public     | photos       | Users can view their own photos.   | PERMISSIVE  | SELECT | (auth.uid() = user_id)                                                                                                                                                                                                                    |
| public     | photos       | photos_own                         | PERMISSIVE  | ALL    | (user_id = auth.uid())                                                                                                                                                                                                                    |
| public     | photos       | photos_private                     | RESTRICTIVE | ALL    | (user_id = auth.uid())                                                                                                                                                                                                                    |
| public     | profiles     | profiles_insert_own                | PERMISSIVE  | INSERT | null                                                                                                                                                                                                                                      |
| public     | profiles     | profiles_only_own_delete           | RESTRICTIVE | DELETE | (id = auth.uid())                                                                                                                                                                                                                         |
| public     | profiles     | profiles_only_own_insert           | RESTRICTIVE | INSERT | null                                                                                                                                                                                                                                      |
| public     | profiles     | profiles_only_own_update           | RESTRICTIVE | UPDATE | (id = auth.uid())                                                                                                                                                                                                                         |
| public     | profiles     | profiles_read                      | PERMISSIVE  | SELECT | true                                                                                                                                                                                                                                      |
| public     | profiles     | profiles_update_own                | PERMISSIVE  | UPDATE | (id = auth.uid())                                                                                                                                                                                                                         |
| storage    | objects      | Owner can delete own files         | PERMISSIVE  | DELETE | ((bucket_id = 'event-photos'::text) AND ((auth.uid())::text = (storage.foldername(name))[1]))                                                                                                                                             |
| storage    | objects      | event-photos read                  | PERMISSIVE  | SELECT | (bucket_id = 'event-photos'::text)                                                                                                                                                                                                        |
| storage    | objects      | event-photos upload                | PERMISSIVE  | INSERT | null                                                                                                                                                                                                                                      |
| storage    | objects      | event_photos_quota                 | RESTRICTIVE | INSERT | null                                                                                                                                                                                                                                      |
| storage    | objects      | files_own                          | PERMISSIVE  | ALL    | ((bucket_id = 'event-photos'::text) AND (((storage.foldername(name))[1] = (auth.uid())::text) OR (EXISTS ( SELECT 1<br>   FROM photos p<br>  WHERE ((p.storage_path = objects.name) AND (p.user_id = auth.uid()))))))                     |
| storage    | objects      | files_private                      | RESTRICTIVE | ALL    | ((bucket_id <> 'event-photos'::text) OR ((storage.foldername(name))[1] = (auth.uid())::text) OR (EXISTS ( SELECT 1<br>   FROM photos p<br>  WHERE ((p.storage_path = objects.name) AND (p.user_id = auth.uid())))))                       |
---
**Қорытынды (2026-12-09):**

- Жақсы жағы: `photos`, `albums`, `album_photos` және `storage.objects` үшін қажетті `RESTRICTIVE` саясаттар бар (`photos_private`, `albums_private`, `album_photos_private`, `files_private`), «Public photos are viewable by everyone.» саясаты жоқ.
- Табылған олқылық: `profiles_read` (PERMISSIVE, SELECT, `true`) барлық профильді оқуға ашады, ал `profiles` үшін restrictive саясаттар тек delete/insert/update-ті жабады. Бұл I-09 ретінде RAID-ке жазылды.
- Қайталанатын `PERMISSIVE` саясаттар қалған (`photos`, `albums`, `album_photos`, `storage.objects`): I-10. `storage.objects` үшін `event-photos read` (SELECT, бүкіл бакет) өзі ашық, оны `files_private` жабады. Сондықтан екінші аккаунтпен тест міндетті.
- Екінші аккаунтпен тест әлі өтпеген, сондықтан KP-17 ашық.
## KP-18: Trivy және gitleaks: іске қосу және CI

**Белгі:** RISK, risk-reserve
**Иесі:** @T0gY5
**Мерзім:** бірінші іске қосу — 2026-12-10. CI — 2026-12-23.
**Байланысты:** I-07, R-02, R-17, STRIDE T-14. Файл: `scan-results.md`

**Не істеймін:**
Екі сканерді іске қосып, нәтижені RAID-ке жазамын. Содан кейін оларды әр Pull Request-ке автоматтандырамын.

**Қабылдау критерийлері:**
- [x] `gitleaks` бүкіл Git тарихында іске қосылды (2026-12-09, 129 коммит), нәтиже `scan-results.md`-ге жазылды.
- [x] `trivy fs` іске қосылды (HIGH/CRITICAL 0, I-07-де жазылған), әр HIGH/CRITICAL табылым RAID-ке проблема немесе тәуекел ретінде жазылды (скриншот жеткіліксіз).
- [x] Құпия табылмады (F-01 құпия емес), сондықтан кілт ауыстыру керек емес. Құпия табылса: кілт ауыстырылды (Gemini және/немесе Supabase), `tag-photo` қайта тесттен өтті, RAID-те проблема және шара жазылды.
- [ ] Нәтиже есептері (`*-report.json`) `.gitignore`-да.
- [ ] GitHub Actions workflow әр Pull Request-те Trivy және gitleaks іске қосады (ресми action-дар, нұсқасы бекітілген).
- [x] I-07 жабылды.
- [ ] `.gitleaksignore` ішіне F-01 fingerprint қосылды, `run_eval.mjs` кілтті `process.env`-тен оқиды.

---

## KP-19: Дербес деректер: келісім, саясат, аккаунтты өшіру

**Белгі:** RISK, risk-reserve
**Иесі:** @T0gY5
**Мерзім:** 2026-12-30
**Байланысты:** I-06, I-08, R-08, R-09, R-10, STRIDE T-09. Файл: `compliance-checklist.md`

**Не істеймін:**
Заң талаптарының ашық тармақтарын жабамын: аймақты тексеру, келісім, құпиялылық саясаты, аккаунтты және файлдарды өшіру.

**Қабылдау критерийлері:**
- [ ] Supabase жобасының аймағы және Gemini API тарифі расталды, нәтиже `compliance-checklist.md` 3-бөлімінде жазылды. Аймақ РК-да болмаса, шешім ADR-ге жазылды.
- [ ] Тіркелу экранында келісім чекбоксы және құпиялылық саясатына сілтеме бар. Келісімсіз тіркелу мүмкін емес.
- [ ] Құпиялылық саясатында: қандай деректер өңделеді, фото Google-ға (Gemini) жіберілетіні, сақтау мерзімі, қолданушы құқықтары, байланыс.
- [ ] Аккаунтты өшіру: алдымен `<user_id>/` папкасындағы Storage файлдары, содан кейін `auth.users` жолы өшеді (Edge Function, service_role). Тест: өшірілген аккаунт бойынша `storage.objects`-те файл қалмайды.
- [ ] ИИ-тегтің ИИ ұсынғанын көрсететін белгі интерфейсте бар.
- [ ] Клиент коды тексерілді: Gemini-ге жіберілетін көшірмеде EXIF жоқ (A-08). Бар болса, өшіру қосылды.
- [ ] Қауіпсіздік инциденті туралы қысқа процедура жазылды (кім, не істейді, кімге хабарлайды).
- [ ] `compliance-checklist.md`-дегі «Ашық» тармақтардың күйі жаңартылды.
