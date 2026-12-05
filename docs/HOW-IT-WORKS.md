# איך הפרויקט עובד — מדריך לפי קבצים

המדריך הזה עוקב אחרי הנתונים מהלחיצה בדפדפן ועד מסד הנתונים וחזרה, ואומר באיזה קובץ קורה כל דבר.
שמות קבצים, פונקציות ונתיבים נשארו באנגלית כמו בקוד.

---

## 1. התמונה הגדולה

```
 דפדפן (React)                         שרת (FastAPI)                      אחסון / חוץ
┌──────────────────────┐   HTTP/JSON   ┌───────────────────────────┐     ┌──────────────────┐
│ App.tsx + components │ ───/api/...─▶ │ routers/*.py  (נקודות API) │ ──▶ │ canvas.db (SQLite)│
│ api.ts (כל הקריאות)  │ ◀──────────── │ models.py / schemas.py     │     └──────────────────┘
└──────────────────────┘               │ ai.py ─────────────────────┼───▶ Claude API (Anthropic)
     vite.config.ts                    │ spec.py (דיאגרמה ← טקסט)   │
     מעביר /api ← :8000                └───────────────────────────┘
```

- **Frontend** רץ על `http://localhost:5173` (Vite).
- **Backend** רץ על `http://localhost:8000` (uvicorn). תיעוד API חי: `http://localhost:8000/docs`.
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

---

## 3. ארבעה מסלולים מקצה לקצה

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

---

## 4. מפת קבצים מלאה

### Backend — `backend/`
| קובץ | תפקיד |
|---|---|
| `app/main.py` | נקודת הכניסה: יוצר את אפליקציית FastAPI, CORS, יוצר טבלאות בהפעלה, מחבר את ה-routers |
| `app/config.py` | הגדרות מ-`.env`: כתובת מסד הנתונים, מפתח API, מודל ברירת מחדל |
| `app/db.py` | חיבור למסד הנתונים; `get_db()` נותן session לכל בקשה. מפעיל foreign keys ב-SQLite (כדי שמחיקת קוביה תמחק את החיבורים שלה) |
| `app/models.py` | טבלאות (SQLAlchemy) |
| `app/schemas.py` | מבני קלט/פלט ל-API (Pydantic). `...In` = מה שנשלח, `...Out` = מה שחוזר, `...Patch` = עדכון חלקי |
| `app/routers/projects.py` | פרויקטים, קוביות, חיבורים, מטלות, ‏`/spec` ו-AI Draw |
| `app/routers/assistant.py` | צ'אט, הצעת מטלות ומסמך אפיון |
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
| `kinds.tsx` | רשימת סוגי הקוביות: לוגו, צבע, הסבר. **להוספת סוג קוביה:** כאן + ב-`BlockKind` ב-models.py |
| `components/Palette.tsx` | פלטת הרכיבים (גרירה/לחיצה) |
| `components/BlockNode.tsx` | איך קוביה נראית על הקנבס, כולל נקודות החיבור בארבעת הצדדים |
| `components/LayersPanel.tsx` | רשימת הקוביות בצד (כמו שכבות): בחירה, שינוי שם, מחיקה |
| `components/PropertiesPanel.tsx` | עריכת קוביה / חיבור / פרויקט. שדות טקסט נשמרים כשיוצאים מהם (blur) |
| `components/TasksPanel.tsx` | מטלות: הוספה, וי, סינון, הצעה מ-AI |
| `components/ChatPanel.tsx` | הצ'אט |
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
| `.vscode/tasks.json` | המשימות שמריצים מ-Terminal ← Run Task |
| `docker-compose.yml` | Postgres, למקרה שתרצה אותו במקום SQLite |
| `docs/roadmap.md` | השלבים ומה גמור |

---

## 5. מושגים שכדאי להכיר

- **Schema מול Model:** ‏`models.py` = איך הנתונים נשמרים במסד. ‏`schemas.py` = איך הם נראים מבחוץ. ההפרדה מאפשרת להסתיר שדות ולבדוק קלט.
- **State כפול בקנבס:** ‏`project.blocks` (הנתונים) ו-`nodes` (מה ש-React Flow מצייר). כל שינוי עובר ב-`putBlock` / `dropBlocks`, שמעדכנות את שניהם יחד.
- **Tool use:** במקום לבקש מקלוד "תחזיר JSON", מגדירים כלי עם סכמה ומחייבים אותו להשתמש בו (`tool_choice`). זה הרבה יותר אמין.
- **בדיקות בלי עלות:** בבדיקות מחליפים את `ai.draw` / `ai.chat` בפונקציה מזויפת, ובודקים שהשרת מטפל נכון בתשובה.

---

## 6. איפה משנים מה — שאלות נפוצות

| רוצה ל... | קבצים |
|---|---|
| להוסיף סוג קוביה (למשל CDN) | `models.py` (`BlockKind`), `kinds.tsx`, ‏`ai.py` (`TIER`) |
| להוסיף שדה לקוביה | `models.py`, ‏`schemas.py`, ‏`api.ts`, ‏`PropertiesPanel.tsx` (ומחיקת `canvas.db`, כי אין עדיין migrations) |
| לשנות איך קלוד מצייר | `ai.py`: ‏`SYSTEM`, ‏`DIAGRAM_TOOL`, ‏`_prompt()` |
| לשנות את מה שקלוד יודע בצ'אט | `ai.py`: ‏`CHAT_SYSTEM`, ‏`_context()` |
| להחליף מודל | `.env`: ‏`AI_MODEL=...` |
| לשנות את פרקי מסמך האפיון | `ai.py`: ‏`SPEC_SYSTEM` |
| לשנות את עיצוב ה-PDF | `export/diagramSvg.ts` (כרטיסים), `export/specDoc.ts` (CSS של המסמך) |
| להוסיף נקודת API | router מתאים + schema + פונקציה ב-`api.ts` |

---

## 7. הרצה יומיומית (VS Code ← Terminal ← Run Task)

| משימה | מתי |
|---|---|
| `2. Backend: install` / `3. Frontend: install` | פעם ראשונה, או כשמשתנה `requirements.txt` / `package.json` |
| `Run app (backend + frontend)` | בכל פעם שעובדים. ואז `http://localhost:5173` |
| `Backend: test` | אחרי שינויים בשרת |
| `Git: commit & push` | מעלה ל-GitHub עם ההודעה שבקובץ `.git/NEXT_COMMIT_MSG` (או פשוט commit רגיל מ-Source Control) |
