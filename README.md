# חדיש | ניהול הזמנות סוף שנה לגנים

מערכת Web בעברית לניהול הזמנות גנים: לקוחות, מוצרים, כמויות, תאריך יעד, משלוח/איסוף, קבצי עיצוב, תמונות ילדים, רשימות שמות, צ׳ק ליסט, דחיפות וחוסרים במלאי.

**גרסה זו מחוברת ל-Supabase** — הנתונים מסונכרנים בין כל המכשירים בזמן אמת.

---

## הפעלה מקומית

```bash
npm install
npm run dev
```

פותחים: http://localhost:3000

---

## הגדרת משתני סביבה

צרו קובץ `.env.local` בשורש הפרויקט:

```env
NEXT_PUBLIC_SUPABASE_URL=https://xxiusjxcfepljfsgoohx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_anon_key_here
```

> ⚠️ לעולם אל תעלו את `.env.local` ל-GitHub. הוא כבר נוסף ל-`.gitignore`.

---

## פריסה ל-Vercel

1. העלו את התיקייה לריפו GitHub.
2. ב-Vercel צרו Project חדש מתוך הריפו.
3. Framework: **Next.js**.
4. הוסיפו את משתני הסביבה בהגדרות Vercel (Settings → Environment Variables).
5. Build Command: `npm run build`.

---

## מבנה הדאטהבייס

טבלה אחת ב-Supabase: `orders`

| עמודה | סוג | תיאור |
|-------|-----|--------|
| id | TEXT PK | מזהה ייחודי |
| customer_name | TEXT | שם לקוח |
| kindergarten_name | TEXT | שם גן |
| phone | TEXT | טלפון |
| delivery_type | TEXT | pickup / shipping |
| due_date | TEXT | תאריך יעד |
| status | TEXT | סטטוס הזמנה |
| items | JSONB | מוצרים וכמויות |
| files | JSONB | קבצים מצורפים (base64 + הצפנה) |
| checklist | JSONB | צ׳ק ליסט |
| created_at | TIMESTAMPTZ | תאריך יצירה |
| updated_at | TIMESTAMPTZ | עדכון אחרון (אוטומטי) |

---

## אבטחה

- קבצים רגישים מוצפנים AES-256-GCM בדפדפן לפני שמירה.
- הסיסמה לעולם לא נשמרת — שמרו אותה בצד.
- Row Level Security (RLS) מופעל על הטבלה.
