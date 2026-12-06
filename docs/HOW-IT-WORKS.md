# איך הפרויקט עובד — מדריך לפי קבצים

המדריך הזה עוקב אחרי הנתונים מהלחיצה בדפדפן ועד מסד הנתונים וחזרה, ואומר באיזה קובץ קורה כל דבר.
שמות קבצים, פונקציות ונתיבים נשארו באנגלית כמו בקוד.

---

## 1. התמונה הגדולה

```
 דפדפן (React)                         שרת (FastAPI)                      אחסון / חוץ
┌──────────────────────┐   HTTP/JSON   ┌───────────────────────────┐     ┌──────────────────┐
│ App.tsx + components │ ───/api/...─▶ │ routers/*.py  (נקודות API) │ ──▶ │ Postgres (Docker)│
│ api.ts (כל הקריאות)  │ ◀──────────── │ models.py / schemas.py     │     └──────────────────┘
└──────────────────────┘               │ ai.py ─────────────────────┼───▶ Claude API (Anthropic)
     vite.config.ts                    │ spec.py (דיאגרמה ← טקסט)   │
     מעביר /api ← :8000                └───────────────────────────┘
```

- **Frontend** רץ על `http://127.0.0.1:5173` (Vite).
- **Backend** רץ על `http://127.0.0.1:8000` (uvicorn). תיעוד API חי: `http://127.0.0.1:8000/docs`.
- שני השרתים מאזינים רק על `127.0.0.1` ולא על `localhost`. בחלק ממחשבי Windows, ‏`localhost` מוביל ל-IPv6 בלבד והדף לא נטען.
- ה-frontend אף פעם לא פונה לפורט 8000 ישירות: הוא קורא ל-`/api/...`, ו-`vite.config.ts` מעביר את זה לשרת ומוריד את ה-`/api`.

---

## 2. סדר קריאה מומלץ ללמידה

| # | קובץ | למה לקרוא אותו |
|---|---|---|
| 1 | `backend/app/models.py` | **הלב.** כל הטבלאות: Project, Block, Edge, Task, Member, ChatMessage, SpecDocument. אם מבינים את זה, מבינים את המערכת |
| 2 | `backend/app/schemas.py` | איך הנתונים נראים כשהם עוברים ב-API (מה נכנס, מה יוצא). Pydantic בודק כל קלט |
| 3 | `backend/app/routers/projects.py` | כל פעולות ה-CRUD: פרויקטים, קוביות, חיבורים, מטלות + AI Draw |
| 4 | `backend/app/spec.py` | 27 שורות: הופך את הדיאגרמה לטקסט שקלוד קורא |
| 5 | `backend/app/ai.py` | כל השיחה עם קלוד: ציור, צ'אט, הצעת מטלות, וסידור אוטומטי של הקוביות |
| 6 | `backend/app/routers/assistant.py` | נקודות ה-API של הצ'אט והצעת המטלות |
| 7 | `frontend/src/api.ts` | המראה של schemas.py בצד הלקוח: טיפוסי TypeScript + פונקציה לכל קריאה |
| 8 | `frontend/src/App.tsx` | המסך הראשי: מחזיק את ה-state, מחבר בין כל הרכיבים |
| 9 | `frontend/src/components/*` | כל חלק במסך בקובץ משלו (פירוט בסעיף 4) |
| 10 | `backend/app/chat_tools.py` | הכלים שבהם קלוד עורך את הקנבס מהצ'אט, ו-Undo. דוגמה טובה ללולאת tool use |
| 11 | `backend/app/gitops.py` | איך השרת מריץ git ו-gh, וכותב את CLAUDE.md מהדיאגרמה |
| 12 | `backend/app/runner.py` + `sandbox.py` | Build with Claude: בראנץ', הרצת Claude Code (גם בתוך Docker), commit ו-PR |

---

## 3. מסלולים מקצה לקצה

### א. מוסיפים קוביה (לחיצה על "Database" בפלטה)
1. `components/Palette.tsx` — הכפתור קורא ל-`onAdd("database")`.
2. `App.tsx` → `addBlock()` — מחשב מיקום פנוי במרכז הקנבס ושם ייחודי (`uniqueName`).
3. `api.ts` → `api.addBlock()` — שולח `POST /api/projects/{id}/blocks`.
4. `routers/projects.py` → `add_block()` — `schemas.BlockIn` בודק את הקלט, יוצר `models.Block`, שומר (`db.commit()`).
5. התשובה חוזרת כ-`BlockOut`, ו-`App.tsx` → `putBlock()` מעדכן את ה-state: גם את `project.blocks` (לרשימה בצד) וגם את `nodes` (לקנבס).
6. `components/BlockNode.tsx` מצייר את הקוביה, עם הלוגו והצבע מ-`kinds.tsx`.

**גרירה:** React Flow מזיז את הקוביה מקומית; כשעוזבים את העכבר, `onNodeDragStop` שולח `PATCH` עם x/y חדשים.

### ב. AI Draw (קלוד מצייר את המערכת)
1. `components/AiDrawDialog.tsx` — שומר את התיאור ובוחר מצב: `replace` (ציור מאפס) או `complete` (השלמה).
2. `api.ts` → `aiDraw()` → `POST /api/projects/{id}/ai/draw`.
3. `routers/projects.py` → `ai_draw()` קורא ל-`ai.draw()`.
4. `ai.py`:
   - `_prompt()` בונה את ההודעה. במצב `complete` היא כוללת את הדיאגרמה הקיימת דרך `spec.py`.
   - `_call_tool()` שולח לקלוד עם **כלי** (`DIAGRAM_TOOL`) ומחייב אותו לענות דרכו. כך מקבלים JSON מובנה (קוביות + חיבורים + הערות) ולא טקסט חופשי.
5. בחזרה ב-`ai_draw()`: מוחק את הישן (ב-`replace`), מסדר מיקומים עם `ai.layout()` (שורות לפי שכבה: ממשק ← API/Auth ← שירותים ← נתונים), יוצר קוביות וחיבורים, ומחזיר את הפרויקט המעודכן.
6. `App.tsx` → `show()` מצייר הכול מחדש ועושה zoom להתאמה.

### ג. צ'אט עם קלוד
1. `components/ChatPanel.tsx` → `api.sendChat()` → `POST /api/projects/{id}/chat`.
2. `routers/assistant.py` → `send_chat()` שולף את ההיסטוריה ושולח ל-`ai.chat()`.
3. `ai.py` → `chat()` — ה-system prompt כולל את **כל הדיאגרמה ורשימת המטלות** (`_context()`), כך שקלוד יודע על מה מדברים. נשלחות רק 20 ההודעות האחרונות.
4. שאלה ותשובה נשמרות ב-`ChatMessage` רק אם קלוד ענה בהצלחה.

**הצעת מטלות** (`Suggest tasks with AI` בלשונית Tasks) עובדת אותו דבר: `ai.suggest_tasks()` עם `TASKS_TOOL`, ו-`assistant.py` → `ai_tasks()` מקשר כל מטלה לקוביה לפי השם.

**קלוד עורך את הקנבס מתוך הצ'אט** (כשהתיבה "Claude can edit the canvas" מסומנת):
1. `routers/assistant.py` ← `send_chat()` יוצר `chat_tools.Editor`, ששומר קודם תמונת מצב (snapshot) של כל הדיאגרמה.
2. `ai.chat()` שולח לקלוד את השיחה יחד עם 7 כלים: `add_block`, ‏`update_block`, ‏`delete_block`, ‏`connect`, ‏`update_connection`, ‏`disconnect`, ‏`add_task`. זו **לולאת tool use**: קלוד מבקש כלי, השרת מריץ אותו (`Editor.run`), התוצאה חוזרת לקלוד, וחוזר חלילה עד שהוא עונה בטקסט.
3. קלוד מתייחס לקוביות לפי השם. אם הוא טעה בשם, הכלי מחזיר לו שגיאה עם רשימת השמות הקיימים, והוא מתקן לבד.
4. כל השינויים והתשובה נשמרים ב-commit אחד. אם קלוד נכשל באמצע, שום דבר לא משתנה.
5. ההודעה שומרת את רשימת השינויים ואת תמונת המצב (`ChatMessage.changes`, ‏`undo`). כפתור **Undo** קורא ל-`POST /chat/{id}/undo`, ו-`chat_tools.restore()` מחזיר את הדיאגרמה בדיוק כמו שהייתה. אפשר לבטל רק את השינוי האחרון, כדי לא לדרוס דברים בטעות.
6. `ChatPanel.tsx` קורא אחרי זה ל-`refresh()` ב-`App.tsx`, שטוען את הדיאגרמה מחדש בלי להזיז את התצוגה.
7. `tests/test_chat_edits.py` בודק את כל זה עם קלוד מדומה.

### ד. ייצוא: דיאגרמה ל-PDF ומסמך אפיון
1. `components/ExportMenu.tsx` — התפריט Export בבר העליון.
2. **דיאגרמה ל-PDF:** `export/diagramSvg.ts` → `buildDiagramSvg()` בונה SVG משלו (לא צילום מסך): כל קוביה הופכת לכרטיס עם שם, טכנולוגיה, תיאור ו"מה הרכיב עושה".
   - `layout()` שומר על הסידור מהקנבס אבל מגדיל רווחים, כי הכרטיסים גבוהים יותר.
   - `wrap()` שובר שורות לפי מדידה אמיתית של הטקסט.
   - טקסט בעברית מיושר לימין אוטומטית (`isRtl`).
   - `diagramPrintHtml()` עוטף את זה בעמוד A4 לרוחב עם שם המערכת למעלה, ו-`export/print.ts` → `printHtml()` פותח את חלון ההדפסה של הדפדפן ("Save as PDF").
3. **מסמך אפיון:** `components/SpecDialog.tsx` → `POST /api/projects/{id}/spec-doc` → `routers/assistant.py` → `ai.write_spec()`.
   - קלוד עונה דרך `SPEC_TOOL` עם מבנה קבוע: כותרת, תקציר ופרקים (פסקאות, רשימות, טבלאות).
   - המסמך נשמר בטבלה `SpecDocument`, אחד לכל שפה, כדי שלא יצטרכו לשלם עליו שוב בכל פתיחה.
   - `export/specDoc.ts` → `specHtml()` הופך אותו לעמוד מעוצב עם הדיאגרמה כאיור 1, ו-`specMarkdown()` לקובץ ‎.md.

### ה. קופסאות (Docker host, Kubernetes, רשת) וקוביות בתוכן
- קופסה היא קוביה רגילה בטבלה `blocks`, עם `kind` שמתחיל ב-`group` ועם `width`/`height`. קוביה שנמצאת בתוכה מחזיקה `parent_id`, וה-x/y שלה **יחסיים לקופסה**, כמו ב-React Flow.
- `App.tsx` → `onDragStop()`: אחרי גרירה, `groupAt()` מוצא את הקופסה הקטנה ביותר שמרכז הקוביה נמצא בתוכה, ו-`setParent()` ממיר מיקום מוחלט ליחסי ושומר.
- `sortNodes()` מסדר את הצמתים כך שקופסה תמיד מופיעה לפני מה שבתוכה, כי React Flow דורש את זה.
- מחיקת קופסה (`deleteBlocks`) לא מוחקת את מה שבתוכה: הקוביות עוברות לקופסה שמעליה ונשארות באותו מקום על המסך.
- השרת בודק ב-`routers/projects.py` → `_check_parent()` שאפשר לשים קוביה רק בתוך קופסה, ושאין לולאה (קופסה בתוך עצמה).

### ו. סוגי חיבורים, מספר מופעים ובחירת מודל
- לכל חיבור יש `kind` (`request`, `event`, `data`, `stream`, `auth`, `deploy`, `depends`). `kinds.tsx` → `EDGE_KINDS` קובע צבע, קו מקווקו ואנימציה, ו-`toEdge()` ב-App מצייר לפי זה.
- `instances` בקוביה: כמה עותקים רצים (למשל 3 שרתים). מוצג כ-×3 וכ"ערימה" של כרטיסים.
- בחירת מודל: `GET /api/ai/models` שואל את Anthropic אילו מודלים המפתח שלך יכול להשתמש בהם. הבחירה נשמרת בפרויקט (`default_model`), ו-`ai._model_for()` משתמש בה.
- לוגו של טכנולוגיה (PostgreSQL, Redis, Docker…) נבחר אוטומטית לפי מה שכתוב בשדה Technology: `kinds.tsx` → `techLogo()`.

### ז. מסד הנתונים: Postgres ב-Docker
- Postgres 16 רץ בקונטיינר (`docker-compose.yml`). הנתונים נשמרים ב-volume בשם `pgdata`, אז הם לא נמחקים כשהקונטיינר נעצר.
- `restart: unless-stopped`: הקונטיינר עולה לבד כש-Docker Desktop נפתח.
- הכתובת ב-`.env` היא `127.0.0.1` ולא `localhost`. ב-Windows, ‏`localhost` מנסה קודם IPv6 ונתקע.
- הפורט מבחוץ הוא 5432, אלא אם מגדירים `DB_PORT` ב-`.env` (למשל 5433, כשמסד Postgres אחר כבר תופס את 5432). צריך לעדכן את אותו פורט גם ב-`DATABASE_URL`.
- `http://127.0.0.1:8000/health` מראה איזה מסד נתונים השרת משתמש בו.
- `app/tools/copy_db.py` מעתיק את כל הנתונים ממסד אחד לאחר (SQLite ← Postgres, או בעתיד ל-Postgres בענן).
- המשימה **Run app (database + backend + frontend)** מעלה קודם את Postgres ואז את השרתים.

### ח. עמודות חדשות במסד נתונים קיים
`db.py` → `add_missing_columns()` רץ בכל הפעלה של השרת. הוא מוסיף לטבלאות קיימות עמודות שנוספו ב-`models.py`, כי `create_all()` יוצר רק טבלאות חדשות. כשהמבנה יתייצב נעבור ל-Alembic.

### ט. לשונית Git: ריפו לכל פרויקט, ו-CLAUDE.md שמתעדכן מהדיאגרמה
- `components/GitPanel.tsx` → `routers/git.py` → `gitops.py`. השרת מריץ `git` (ו-`gh` אם מותקן) בתיקיית הפרויקט, עם רשימת ארגומנטים ובלי shell. כל פקודה והפלט שלה נשמרים ב-`gitops.LOG` ומוצגים בחלון "Activity" שנראה כמו טרמינל.
- **New repo:** יוצר תיקייה ב-`WORKSPACE_DIR` (ברירת מחדל: `~/ArchitectureCanvasProjects`), מריץ `git init`, כותב `README.md`, ‏`CLAUDE.md` ו-`docs/ARCHITECTURE.md`, ועושה commit. אם מסמנים GitHub, יוצר גם ריפו פרטי: קודם מנסה עם GitHub CLI, ואם הוא לא מותקן, עם `GITHUB_TOKEN`.
- **Existing folder / Clone:** מחבר תיקייה קיימת, או מוריד ריפו לתיקיית העבודה.
- **Sync diagram → CLAUDE.md:** כותב את הדיאגרמה ל-`CLAUDE.md` (בתוך בלוק מסומן, כך שמה שכתבת בעצמך בקובץ נשמר), ל-`docs/ARCHITECTURE.md` ול-`docs/architecture.svg`, ואז commit ו-push. כש-Claude Code או Claude Desktop פותחים את התיקייה, הם קוראים את `CLAUDE.md` ויודעים מה הארכיטקטורה.
- **Claude Project kit:** מוריד קובץ הקשר (`... - Claude context.md`) ופותח את claude.ai/projects. מעלים את הקובץ ל-Project בעצמך, כי ל-claude.ai Projects אין API.
- **Folder / VS Code:** פותחים את התיקייה בסייר הקבצים או ב-VS Code.
- **Create private repo on GitHub:** הכפתור מופיע כשיש ריפו מקומי שעוד לא מחובר ל-GitHub, למשל כשהניסיון הראשון נכשל. הוא קורא ל-`POST /git/github` ← `gitops.create_github_repo()`, יוצר את הריפו ודוחף אליו. אין צורך להתחיל מחדש.
- **Link:** אם יצרת ריפו ריק ב-github.com בעצמך, מדביקים את הכתובת שלו, והשרת מחבר ודוחף (`POST /git/remote`).

**איך יוצרים ריפו ב-GitHub, ולמה זה נכשל עם 403:**
1. `create_github_repo()` מנסה קודם עם **GitHub CLI** (`gh repo create ... --push`). הוא משתמש בהתחברות שלך ל-GitHub, וזו הדרך המומלצת.
2. אם `gh` לא מותקן, הוא שולח בקשה ל-API של GitHub עם `GITHUB_TOKEN` מ-`.env`.
3. הטוקן שלנו הוא **fine-grained**, ומוגבל לריפו אחד (`architecture-canvas`). אין לו הרשאה ליצור ריפו חדש, ולכן GitHub מחזיר **403 Resource not accessible by personal access token**. זה בכוונה: טוקן שדולף לא יכול לעשות הרבה נזק.
4. גם כש-GitHub נכשל, הריפו המקומי כבר נוצר עם commit ראשון. השגיאה המלאה מופיעה ב-Activity.

**התקנה חד-פעמית של GitHub CLI (פותרת את ה-403):**
```
winget install GitHub.cli
```
סוגרים ופותחים מחדש את VS Code, ואז:
```
gh auth login
```
בוחרים GitHub.com ← HTTPS ← Login with a web browser. אחר כך לוחצים בלשונית Git על **Create private repo on GitHub**. בראש הלשונית יופיע "(GitHub CLI)" במקום "(GITHUB_TOKEN)".

### י. Build with Claude: קלוד כותב את הקוד (שלב 3)
1. `components/BuildDialog.tsx`: בוחרים מה לבנות (קוביות שנבחרו, מטלה, או כל המערכת), מיקוד (backend, ‏frontend וכו') והוראות. אפשר להתחיל גם מכפתור הפטיש ליד מטלה.
2. `routers/runs.py` → `start_run()` יוצר רשומת `Run`, ו-`runner.build_prompt()` בונה את הפרומט: מפרט הקוביות שנבחרו (`spec.py`), המטלה, וכללים (לעבוד רק בריפו, לא לעשות commit, להוסיף בדיקות, לסיים ב-`## Report`).
3. `runner.execute()` רץ ב-thread נפרד:
   - בודק שהריפו נקי, יוצר בראנץ' `claude/<שם>-<זמן>` ומסנכרן את `CLAUDE.md`.
   - מריץ את **Claude Code** (`claude -p --output-format stream-json`) בתיקיית הפרויקט. הפרומט עובר דרך stdin.
   - כל אירוע JSON שחוזר הופך לשורה קריאה ביומן (`_describe_event`): 🛠 על כלי שהופעל, 💬 על טקסט, ⚠ על שגיאה.
   - בסוף: commit, ‏push, ‏PR (עם `gh`, או קישור compare אם הוא לא מותקן), חזרה לבראנץ' המקורי, והדוח של קלוד נשלח לצ'אט.
4. **הרשאות:** Claude Code יכול לערוך קבצים ולהריץ רק את הפקודות שב-`ALLOWED_TOOLS` (npm, ‏pip, ‏pytest, ‏git status/diff...). כל השאר נחסם, כי במצב `-p` אין מי שיאשר.
5. **חשבון:** ברירת המחדל היא `CLAUDE_AUTH=subscription`. השרת מסיר את `ANTHROPIC_API_KEY` מהסביבה של Claude Code, כך שהשימוש יורד מהמנוי שלך ולא מהמפתח.
6. **בטיחות:** ריצה שנכשלה נשמרת כ-commit בשם "WIP" בבראנץ' של קלוד. ריצה שבוטלה נמחקת. ה-main שלך לא משתנה בשום מקרה. ריצה שהייתה באמצע כשהשרת עלה מחדש מסומנת כנכשלה.
7. `tests/test_runs.py` בודק את כל הזרימה עם `fake_claude.py` במקום Claude Code האמיתי.
8. **ארגז חול (Sandbox) ב-Docker:** בחלון Build יש תיבה "Run in a Docker sandbox". כשהיא מסומנת:
   - `sandbox.docker_args()` מריץ את Claude Code בתוך קונטיינר (`docker/claude-runner/Dockerfile`) במקום על המחשב. הקונטיינר רואה רק את תיקיית הפרויקט, שמחוברת אליו כ-`/workspace`.
   - הוא רץ כמשתמש רגיל ולא כ-root, בלי הרשאות לינוקס (`--cap-drop ALL`, `no-new-privileges`), ועם הגבלה על CPU, זיכרון ומספר תהליכים.
   - בגלל שהנזק האפשרי מוגבל לקונטיינר, מותר שם לקלוד להריץ כל פקודה (`SANDBOX_TOOLS`), למשל להתקין חבילות ולהריץ בדיקות.
   - **התחברות:** קונטיינר לא יכול לפתוח דפדפן, אז מריצים פעם אחת `claude setup-token` ושמים את הטוקן ב-`.env` בשם `CLAUDE_CODE_OAUTH_TOKEN`. הטוקן עובר לקונטיינר לפי שם בלבד (`--env NAME`), כך שהוא לא מופיע בפקודה ולא ביומן.
   - ביטול או חריגה מהזמן עוצרים גם את הקונטיינר (`docker kill`).
   - **מה עוד לא מוגבל:** הרשת. קלוד צריך את ה-API של Anthropic ואת npm ו-pip. כדי להגביל גם אותה צריך proxy עם רשימת אתרים מותרים.
   - בדיקה מהירה: המשימה **Claude sandbox: check it works**.

### יא. טרמינל אמיתי בתוך הדף
1. כפתור **Terminal** בבר העליון פותח את `components/TerminalPanel.tsx` מתחת לקנבס. הטרמינל עצמו הוא **xterm.js**, אותה ספרייה ש-VS Code משתמש בה.
2. הדפדפן פותח **WebSocket** אל `/api/projects/{id}/terminal`. ‏Vite מעביר אותו לשרת (`ws: true` ב-`vite.config.ts`).
3. `routers/terminal.py` בודק שה-Origin הוא האתר שלנו. זה חשוב כי WebSocket לא מוגן ב-CORS, ובלי הבדיקה כל אתר שפתוח בדפדפן היה יכול להריץ פקודות במחשב. אחר כך הוא בוחר תיקייה: תיקיית הפרויקט אם יש, ואחרת `~/ArchitectureCanvasProjects`.
4. `terminal.py` מפעיל PowerShell בתוך **pseudo-terminal**: ‏ConPTY דרך `pywinpty` ב-Windows, ו-`pty` ב-Linux/Mac. ‏thread אחד קורא פלט ומעביר לדפדפן, והקלדות חוזרות כ-JSON ‏`{type:"input"}`. שינוי גודל החלון נשלח כ-`{type:"resize"}`.
5. הסביבה של הטרמינל לא כוללת את `ANTHROPIC_API_KEY` ו-`GITHUB_TOKEN`, כדי שהמפתחות לא יודפסו בטעות. ‏`claude` ו-`gh` משתמשים בהתחברות הרגילה שלך.
6. הטרמינל עובד רק כשהשרת רץ על המחשב שלך (127.0.0.1). אם האפליקציה תעלה לשרת ציבורי, צריך לכבות אותו או להוסיף התחברות.

### יב. שגיאות: איך יודעים איפה נפלנו
אנחנו בשלב ניסויים, אז כל שגיאה נתפסת ונרשמת בשני מקומות: בדף ובטרמינל של השרת.
1. **קריסה של חלק במסך** (`components/ErrorBoundary.tsx`): כל לשונית בפאנל הימני, הטרמינל וכל חלון (Build, ‏AI Draw, אפיון) עטופים ב-Error Boundary. אם אחד מהם קורס, רק הוא מוחלף בקופסה אדומה עם ההודעה, פרטים טכניים, **Try again** ו-**Copy details**. שאר המסך ממשיך לעבוד. כל האפליקציה עטופה גם היא, כך שאין יותר מסך לבן.
2. **כפתור הבאג האדום** (`components/DebugPanel.tsx`, ‏`debug.ts`): מופיע למטה משמאל ברגע שקרתה שגיאה, עם מספר השגיאות. לחיצה מציגה את הרשימה: קריסות, שגיאות JavaScript, ‏Promise שנכשל, תשובות 5xx מהשרת, ו"השרת לא זמין". **Copy all** מעתיק הכול, וזה מה שכדאי לשלוח לי.
3. **בקשות לשרת** (`api.ts` ← `req`): כל שגיאה אומרת איזו בקשה נכשלה (למשל `POST /projects/.../git/sync-docs`). אם השרת לא עונה, ההודעה אומרת להריץ את **4. Backend: run**.
4. **בצד השרת** (`main.py` ← `unexpected_error`, ‏`routers/debug.py`): כל חריגה לא צפויה מודפסת בטרמינל של **4. Backend: run** עם traceback מלא, והדפדפן מקבל הודעה קצרה עם שם הבקשה וסוג השגיאה. גם השגיאות מהדפדפן נשלחות לשרת (`POST /debug/client-error`) ומודפסות באותו טרמינל, בשורות שמתחילות ב-`BROWSER`. ב-`http://127.0.0.1:8000/debug/errors` רואים את 100 השגיאות האחרונות משני הצדדים.

**הבאג שגילינו כך:** Sync בלשונית Git גרם למסך לבן. ‏`useEffect(() => ref.scrollIntoView())` מחזיר את מה ש-`scrollIntoView` מחזירה, ובדפדפנים חדשים זה Promise. ‏React חושב שזו פונקציית ניקוי, מנסה להריץ אותה וקורס ("destroy is not a function"). הפתרון: לשים סוגריים מסולסלים, כך שה-effect לא מחזיר כלום.

### יג. כל המערכת ב-Docker, ו-CI ב-GitHub
**פקודה אחת שמרימה הכול:** `docker compose --profile app up --build`, ואז `http://localhost:8080`.
- `docker-compose.yml` מגדיר שלושה שירותים: `db` (‏Postgres), ‏`backend` ו-`web`. שני האחרונים נמצאים ב-**profile** בשם `app`, אז `docker compose up -d db` (המשימה **1. Database**) עדיין מרים רק את מסד הנתונים לפיתוח מקומי.
- `backend/Dockerfile`: פייתון 3.12, ‏git ומשתמש רגיל (לא root). ה-healthcheck בודק את `/health`, ו-`web` עולה רק אחרי שהשרת בריא.
- `frontend/Dockerfile`: **multi-stage**. השלב הראשון בונה את האתר עם Node (`npm run build`), והשני הוא nginx קטן שמגיש רק את התוצאה, בלי Node ובלי `node_modules`.
- `frontend/nginx.conf` עושה את מה ש-Vite עושה בפיתוח: בקשות ל-`/api/...` עוברות ל-`backend:8000` בלי הקידומת. כותרות ה-`Upgrade` מעבירות גם את ה-WebSocket של הטרמינל.
- בתוך Docker אין גישה לתיקיות שלך במחשב, ולכן Build with Claude והטרמינל מיועדים להרצה המקומית. שאר הפיצ'רים עובדים, והריפויים נשמרים ב-volume בשם `workspace`.

**CI** (`.github/workflows/ci.yml`) רץ בכל push ומכיל שלוש עבודות:
1. **Backend tests:** מתקין את החבילות ומריץ את 6 הבדיקות. קלוד מוחלף בזיופים, אז לא צריך מפתחות.
2. **Frontend:** ‏`npm ci` ו-`npm run build` (בדיקת טיפוסים + בנייה).
3. **Docker:** בונה את האימג'ים של האפליקציה ושל ה-sandbox, מרים את כל המערכת ובודק דרך nginx ש-`/api/health` מחזיר Postgres ושהדף נטען.

התג הירוק בראש ה-README מראה את מצב ה-CI האחרון.

---

## 4. מפת קבצים מלאה

### Backend — `backend/`
| קובץ | תפקיד |
|---|---|
| `app/main.py` | נקודת הכניסה: יוצר את אפליקציית FastAPI, CORS, יוצר טבלאות בהפעלה, מחבר את ה-routers |
| `app/config.py` | הגדרות מ-`.env`: כתובת מסד הנתונים, מפתח API, מודל ברירת מחדל |
| `app/db.py` | חיבור למסד הנתונים (Postgres, או SQLite כגיבוי); `get_db()` נותן session לכל בקשה; `add_missing_columns()` |
| `app/tools/copy_db.py` | העתקת כל הנתונים בין מסדי נתונים |
| `app/gitops.py` | הרצת git ו-gh, יומן הפעולות, כתיבת CLAUDE.md ו-docs/, יצירת ריפו ב-GitHub |
| `app/routers/git.py` | נקודות ה-API של לשונית Git |
| `app/runner.py` | Build with Claude: בראנץ', הרצת Claude Code, יומן, commit, ‏push ו-PR |
| `app/routers/runs.py` | התחלה, מעקב וביטול של ריצות, ו-`/sandbox` (האם ה-sandbox מוכן) |
| `app/sandbox.py` | הרצת Claude Code בתוך קונטיינר Docker: פקודת `docker run`, התחברות, עצירה |
| `app/tools/sandbox_check.py` | בדיקה שה-sandbox עובד מקצה לקצה |
| `app/terminal.py` | טרמינל: PowerShell בתוך pty, וגשר בינו לבין ה-WebSocket |
| `app/routers/terminal.py` | נקודת ה-WebSocket של הטרמינל ובדיקת Origin |
| `app/models.py` | טבלאות (SQLAlchemy) |
| `app/schemas.py` | מבני קלט/פלט ל-API (Pydantic). `...In` = מה שנשלח, `...Out` = מה שחוזר, `...Patch` = עדכון חלקי |
| `app/routers/projects.py` | פרויקטים, קוביות, חיבורים, מטלות, ‏`/spec` ו-AI Draw |
| `app/routers/assistant.py` | צ'אט, הצעת מטלות ומסמך אפיון |
| `app/chat_tools.py` | הכלים שקלוד משתמש בהם כדי לערוך את הדיאגרמה מהצ'אט, ו-Undo |
| `app/routers/debug.py` | קבלת שגיאות מהדפדפן, ו-`/debug/errors` |
| `app/spec.py` | דיאגרמה ← טקסט (גם לכפתור Prompt וגם להקשר של קלוד) |
| `app/ai.py` | כל הקריאות לקלוד + `layout()` |
| `tests/test_ai_draw.py`, `tests/test_assistant.py` | בדיקות שמחליפות את קלוד בתשובה מדומה (לא עולות כסף). מריצים עם המשימה **Backend: test** |
| `requirements.txt` | חבילות Python |

### Frontend — `frontend/src/`
| קובץ | תפקיד |
|---|---|
| `main.tsx` | טוען את React ואת ה-CSS |
| `App.tsx` | המסך כולו: בר עליון, פאנל שמאלי, קנבס, פאנל ימני. מחזיק את ה-state (`project`, `nodes`, `edges`) ואת כל הפעולות |
| `api.ts` | טיפוסים + כל הקריאות לשרת. כל שינוי ב-schemas.py צריך שינוי מקביל כאן |
| `kinds.tsx` | כל סוגי הקוביות לפי קטגוריות (לוגו, צבע, הסבר), קופסאות, לוגואים של טכנולוגיות, וסוגי חיבורים |
| `components/Palette.tsx` | פלטת הרכיבים (גרירה/לחיצה) |
| `components/BlockNode.tsx` | איך קוביה (`BlockNode`) וקופסה (`GroupNode`, עם שינוי גודל) נראות על הקנבס, כולל נקודות החיבור |
| `components/LayersPanel.tsx` | רשימת הקוביות בצד (כמו שכבות): בחירה, שינוי שם, מחיקה |
| `components/PropertiesPanel.tsx` | עריכת קוביה / חיבור / פרויקט. שדות טקסט נשמרים כשיוצאים מהם (blur) |
| `components/TasksPanel.tsx` | מטלות: הוספה, וי, סינון, הצעה מ-AI |
| `components/ChatPanel.tsx` | הצ'אט |
| `components/BuildDialog.tsx` | חלון Build with Claude: בחירה, יומן חי, דוח וקישור ל-PR |
| `components/GitPanel.tsx` | לשונית Git: ריפו, סנכרון CLAUDE.md, pull/push, יומן פעולות, Claude Project kit |
| `components/TerminalPanel.tsx` | הטרמינל בתחתית הקנבס (xterm.js + WebSocket) |
| `components/ErrorBoundary.tsx` | תופס קריסה של חלק במסך ומציג מה נשבר |
| `components/DebugPanel.tsx`, `debug.ts` | כפתור הבאג: רשימת כל השגיאות, ושליחה שלהן לשרת |
| `components/AiDrawDialog.tsx` | חלון AI Draw |
| `components/ExportMenu.tsx` | תפריט Export |
| `components/SpecDialog.tsx` | מסמך האפיון: יצירה, תצוגה מקדימה, PDF, ‏Markdown |
| `export/diagramSvg.ts` | בניית SVG של הדיאגרמה לייצוא |
| `export/specDoc.ts` | מסמך האפיון ← HTML / Markdown |
| `export/print.ts` | הדפסה ל-PDF, הורדת קבצים, `esc()` נגד הזרקת HTML |
| `styles.css` | כל העיצוב, מחולק לפי אזורים |

### שורש הפרויקט
| קובץ | תפקיד |
|---|---|
| `.env` | סודות והגדרות מקומיות. **לא נכנס ל-Git.** כאן שמים את `ANTHROPIC_API_KEY` |
| `.env.example` | תבנית ל-`.env` (כן נכנס ל-Git, בלי ערכים אמיתיים) |
| `docker/claude-runner/Dockerfile` | האימג' של ה-sandbox: Node, ‏Python, ‏git ו-Claude Code |
| `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf` | הרצת כל המערכת ב-Docker |
| `.github/workflows/ci.yml` | ה-CI: בדיקות, בנייה ואימג'ים בכל push |
| `.vscode/tasks.json` | המשימות שמריצים מ-Terminal ← Run Task |
| `docker-compose.yml` | ‏Postgres 16 לפיתוח (`docker compose up -d db`), וכל המערכת עם `--profile app`. הפורט בחוץ נקבע ב-`DB_PORT` |
| `docs/examples/` | דוגמה: מסמך הארכיטקטורה המודפס של מערכת הדמו |
| `docs/roadmap.md` | השלבים ומה גמור |

---

## 5. מושגים שכדאי להכיר

- **Schema מול Model:** ‏`models.py` = איך הנתונים נשמרים במסד. ‏`schemas.py` = איך הם נראים מבחוץ. ההפרדה מאפשרת להסתיר שדות ולבדוק קלט.
- **State כפול בקנבס:** ‏`project.blocks` (הנתונים) ו-`nodes` (מה ש-React Flow מצייר). כל שינוי עובר ב-`putBlock` / `dropBlocks`, שמעדכנות את שניהם יחד.
- **Tool use:** במקום לבקש מקלוד "תחזיר JSON", מגדירים כלי עם סכמה ומחייבים אותו להשתמש בו (`tool_choice`). זה הרבה יותר אמין. מודלים שלא מקבלים חיוב כזה מקבלים `tool_choice: auto` והוראה מפורשת (`ai._call_tool`).
- **לולאת tool use (סוכן):** בצ'אט קלוד מפעיל כלים שוב ושוב. השרת מריץ כל כלי ומחזיר את התוצאה, עד שקלוד עונה בטקסט (`ai.chat`). זה העיקרון שעליו בנוי כל סוכן AI, כולל Claude Code.
- **Sandbox:** קוד שסוכן מריץ רץ בקונטיינר שרואה רק את תיקיית הפרויקט, בלי root ועם הגבלות משאבים. בגלל זה מותר שם יותר (`sandbox.py`).
- **WebSocket ו-CORS:** ‏CORS לא מגן על WebSocket, ולכן הטרמינל בודק את כותרת ה-`Origin` בעצמו (`routers/terminal.py`).
- **בדיקות בלי עלות:** בבדיקות מחליפים את `ai.draw` / `ai.chat` בפונקציה מזויפת, ובודקים שהשרת מטפל נכון בתשובה.

---

## 6. איפה משנים מה — שאלות נפוצות

| רוצה ל... | קבצים |
|---|---|
| להוסיף סוג קוביה | `models.py` (`BlockKind`), ‏`kinds.tsx` (`KINDS`), ‏`api.ts` (`BlockKind`), ‏`ai.py` (`TIER`) |
| להוסיף סוג קופסה | אותם קבצים, עם שם שמתחיל ב-`group` |
| להוסיף לוגו לטכנולוגיה | `kinds.tsx` → `TECH` |
| להוסיף סוג חיבור | `models.py` (`EdgeKind`), ‏`kinds.tsx` (`EDGE_KINDS`), ‏`api.ts` (`EdgeKind`) |
| להוסיף שדה לקוביה | `models.py`, ‏`schemas.py`, ‏`api.ts`, ‏`PropertiesPanel.tsx`. העמודה תתווסף אוטומטית בהפעלה הבאה (`add_missing_columns`) |
| לשנות איך קלוד מצייר | `ai.py`: ‏`SYSTEM`, ‏`DIAGRAM_TOOL`, ‏`_prompt()` |
| לשנות את מה שקלוד יודע בצ'אט | `ai.py`: ‏`CHAT_SYSTEM`, ‏`_context()` |
| להחליף מודל | `.env`: ‏`AI_MODEL=...` |
| לאפשר לקלוד עוד פקודות בזמן Build | `runner.py` → `ALLOWED_TOOLS` |
| להשתמש במפתח API ב-Build במקום במנוי | `.env`: ‏`CLAUDE_AUTH=api_key` |
| לשנות את פרקי מסמך האפיון | `ai.py`: ‏`SPEC_SYSTEM` |
| לשנות את עיצוב ה-PDF | `export/diagramSvg.ts` (כרטיסים), `export/specDoc.ts` (CSS של המסמך) |
| להוסיף נקודת API | router מתאים + schema + פונקציה ב-`api.ts` |

---

## 7. הרצה יומיומית (VS Code ← Terminal ← Run Task)

| משימה | מתי |
|---|---|
| `2. Backend: install` / `3. Frontend: install` | פעם ראשונה, או כשמשתנה `requirements.txt` / `package.json` |
| `Run app (database + backend + frontend)` | בכל פעם שעובדים (Docker Desktop פתוח). ואז `http://127.0.0.1:5173` |
| `Backend: test` | אחרי שינויים בשרת |
| `Check tools (git, gh, claude, code)` | לבדוק מה מותקן. אם `gh` חסר, ראה "איך יוצרים ריפו ב-GitHub" בסעיף ט |
| `Claude Code: install` / `Claude Code: create sandbox token` | פעם אחת במחשב חדש: מתקין את Claude Code ויוצר את הטוקן ל-`.env` (גם כש-`claude` לא ב-PATH) |
| `Claude sandbox: build image` / `Claude sandbox: check it works` | פעם אחת, לפני Build with Claude ב-sandbox (סעיף י, 8) |
| `Git: commit & push` | מעלה ל-GitHub עם ההודעה שבקובץ `.git/NEXT_COMMIT_MSG` (או פשוט commit רגיל מ-Source Control) |

---

## 8. התקנה במחשב חדש, ובעיות שכבר פגשנו

**הסדר במחשב חדש:**
1. מתקינים Docker Desktop, ‏Python 3.12, ‏Node 22, ‏git ו-VS Code.
2. ‏`git clone`, ופותחים את התיקייה ב-VS Code (ולוחצים Trust).
3. מעתיקים את `.env.example` ל-`.env` וממלאים בו את `ANTHROPIC_API_KEY`, ואם רוצים sandbox גם את `CLAUDE_CODE_OAUTH_TOKEN`.
4. מריצים את המשימות **2. Backend: install** ו-**3. Frontend: install**, ואז **Run app**.
5. בשביל Build with Claude ב-sandbox: ‏**Claude sandbox: build image**, ואז **Claude sandbox: check it works**.

**בעיות שקרו בהתקנה על הלפטופ, ומה הפתרון:**

| מה רואים | למה זה קורה | מה עושים |
|---|---|---|
| ‏`npm` נכשל עם `UnauthorizedAccess` / execution policy | ‏PowerShell חוסם את `npm.ps1` | המשימות כבר משתמשות ב-`npm.cmd`. בטרמינל: `npm.cmd install` |
| ‏Postgres: ‏`port is already allocated` | מסד Postgres אחר במחשב כבר תופס את 5432 | ב-`.env`: ‏`DB_PORT=5433`, וב-`DATABASE_URL` לשנות ל-`:5433` |
| הדף לא נטען ב-`localhost:5173` | ‏Vite האזין רק על IPv6 | ‏Vite מאזין עכשיו על `127.0.0.1`, ולכן פותחים `http://127.0.0.1:5173` |
| ‏Vite קורס עם `Unterminated string literal` בתוך `node_modules` | הורדה נקטעה באמצע ברשת איטית, והקובץ חתוך | מריצים `npm.cmd ci`, שמוחק ומתקין מחדש |
| ‏Git: ‏`Author identity unknown` | אין שם ואימייל של git במחשב | ‏`gitops._git_identity` משתמש בזהות ברירת מחדל ("Architecture Canvas"). כדי שה-commits יהיו בשמך: `git config --global user.name "..."` ו-`git config --global user.email "..."` |
| ‏`claude` לא מזוהה אחרי ההתקנה | ההתקנה שמה אותו ב-`%USERPROFILE%\.local\bin`, שלא נמצא ב-PATH | המשימות מוצאות אותו שם לבד. אפשר להוסיף את התיקייה ל-PATH |
| ההתקנה של Claude Code נכשלת: "file is being used by another process" | הורדה קודמת עוד רצה ברקע | מחכים שתסתיים (ברשת איטית זה לוקח כמה דקות) |
| ‏AI Draw / צ'אט נכשלים עם `401` | ב-`ANTHROPIC_API_KEY` נמצא ה-ID של המפתח, לא המפתח | המפתח עצמו מוצג פעם אחת בלבד, ביצירה (`sk-ant-...`). אם הוא אבד, יוצרים מפתח חדש. זה לא עולה כלום |
| ‏Claude Code בטרמינל של VS Code מחייב את ה-API ולא את המנוי | ‏VS Code טוען את `.env` לטרמינל, כולל `ANTHROPIC_API_KEY` | בטרמינל: `Remove-Item Env:ANTHROPIC_API_KEY`. ב-`/status` צריך להופיע המנוי |
| שינוי בקוד השרת לא נטען | ‏`--reload` לא תמיד מזהה שינוי שנעשה מחוץ ל-Windows | שומרים שוב את הקובץ, או Restart Running Task ← **4. Backend: run** |
