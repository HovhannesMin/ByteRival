# ByteRival-ի արտադրական աուդիտ և հանրային բետայի պատրաստվածություն

**Ամսաթիվը՝ 2026-12-10, Երևանի ժամանակով**

**Եզրակացություն՝ NOT READY FOR PUBLIC BETA**

Մեկուսացված փորձարկումներում հաստատվել են հաշիվների հիմնական հոսքերը, դասախոսի և ուսանողի իրավասությունների տարանջատումը, պաշտոնական միավորների մեկանգամյա գրանցումը և 10 միաժամանակյա դասարանում 500 մասնակցի խաղը։ 500-ը այս Mac-ի չափումն է։ Գործող Render Free միջավայրի դասարանային տարողունակությունը չի չափվել։ Կայքում դեռ նախորդ թողարկումն է, արդի վերականգնման կետը չի փորձարկվել, և այս աուդիտի շրջանակում իրական ստացողի առաքում չի կատարվել։ Հանրային մեկնարկի համար անհրաժեշտ են ստորև նշված ընդունման ստուգումները։

## 1. Աուդիտի սահմանը և տարբերակները

| Կետ | Ստուգված արժեք |
| --- | --- |
| Ակտիվ պահոց | `/Users/hovo/Desktop/ByteRival` |
| Աուդիտի ճյուղ | `audit/byterival-public-beta-readiness` |
| Սկզբնական commit և հետդարձի հենակետ | `b707fc0d30e04bebd4987b8b4fcc69f60473c9eb`, `backup/pre-public-beta-audit` |
| Տեղական ստուգված կոդի թողարկման թեկնածու | `842334408a379733f450d3e522d17cea885a1384` |
| Սկզբնական աշխատանքային վիճակ | `feature/control-center`, մաքուր։ Նախկին ճյուղերն ու tag-երը պահպանված են։ |
| GitHub և հաստատված հեռակա `main` | [HovhannesMin/ByteRival](https://github.com/HovhannesMin/ByteRival) · `66ad541a17674c1aebdcfca1bafc084791003e04` |
| Render-ի ակտիվ թողարկում | Նույն `66ad541a17674c1aebdcfca1bafc084791003e04`, հրապարակված 2026-12-07-ին։ [ByteRival](https://byterival.onrender.com) |
| Production Neon-ի վերջին միգրացիա | `022_control_center.sql` |
| Թեկնածուի լրացուցիչ միգրացիա | `023_answer_retention.sql`, կիրառվել է մեկուսացված փորձարկումներում։ Գործող Neon-ում դեռ 022-ն է։ |

Արտադրական ստուգումը սահմանափակվել է HTTP GET-երով, Render-ի հարցումներով և Neon-ի `REPEATABLE READ READ ONLY` հաշվարկներով։ Փորձնական գրառումները ստեղծվել են միայն տեղական SQLite և loopback PostgreSQL բազաներում։ Գործող ծառայության կարգավորման, հաշիվների, պատմության, միգրացիաների և հրապարակման փոփոխություններ չեն կատարվել։ Աուդիտի ընթացքում նամակները փորձարկվել են միայն մեկուսացված outbox-ում և նմանակված Gmail HTTP արձագանքներով՝ ըստ սեփականատիրոջ ընտրության։

## 2. Ճարտարապետություն և վստահության սահմաններ

- **Frontend.** React, Vite, Router-ի բաժանված էջեր, երկու լեզու և երեք թեմայի ընտրություն։ Կայքը միևնույն ծագումից սպասարկում է UI-ը, API-ն, մեդիան և Socket.IO-ն։ [client/main.tsx](../../client/main.tsx#L82), [vite.config.ts](../../vite.config.ts#L4)
- **Backend.** Մի Node.js/Express գործընթաց։ Խաղի փուլը, ժամկետը, գնահատումը և վերջնական արդյունքը որոշում է սերվերը։ Պատասխանի մուտքի պահը գրանցվում է մինչև հերթը, խմբավորված թարմացումը հաստատվում է DB գործարքից հետո։ Դասարանի ընթացիկ փուլերն ու draft-երը պահվում են DB-ում, կապերի առկայությունն ու հրապարակային հյուրի solo խաղը՝ գործընթացի հիշողությունում։ [server/index.ts](../../server/index.ts#L43), [server/game.ts](../../server/game.ts#L648), [server/guest-practice.ts](../../server/guest-practice.ts#L87)
- **Ճիշտ պատասխաններ.** Մինչև reveal-ի ավարտելի հարցը հասնում է խաղացողին հանրային սխեմայով։ Այն հեռացնում է ճիշտ ընտրանքների դրոշները, բացատրությունները, puzzle հերթականությունները, կառույցների զույգերը և ընդունվող typed արժեքները։ Պահպանված draft-ը հասնում է իր նստատեղին։ Մատչելի մեդիան ստուգվում է ըստ խաղի հարցի և մասնակցի իրավունքի։ [server/answer-order.ts](../../server/answer-order.ts#L4), [server/game.ts](../../server/game.ts#L866), [server/http.ts](../../server/http.ts#L1292)
- **Ինքնություն.** Առանձին Super Admin, դասախոս, գրանցված ուսանող և հյուր։ Կազմակերպության դասախոսին տրվում է կապ և իր ռեսուրսների իրավունք։ Organization Admin-ի գործող իրավունք չի հայտնաբերվել։ Պատմական organization membership ձևաչափի պահպանումը դեր չի շնորհում։ [server/control-data.ts](../../server/control-data.ts#L192), [server/control-routes.ts](../../server/control-routes.ts#L85)
- **Բազա.** Node `pg` և SQLite WAL։ Մեկ PostgreSQL կապով pool, FIFO հերթ և schema-ով PostgreSQL transaction advisory lock։ Ներքին գործարքները savepoint են, տեղափոխումը՝ հավելվածի startup migration հրամանով։ [server/db.ts](../../server/db.ts#L23), [server/async-store.ts](../../server/async-store.ts#L18), [server/index.ts](../../server/index.ts#L43)

## 3. Հնարավորությունների ստուգման մատրից

**VERIFIED WORKING** նշանակում է տվյալ տողի նկարագրված արդյունքը ստուգվել է փորձնական հոսքով։ **PARTIALLY WORKING** ընդգրկում է գործունակ միջուկ՝ չստուգված կամ բացակայող մասերով։ **NOT VERIFIED** նշում է տվյալ մակերեսի չստուգված արդյունքը։ «Արտ.» սյունակում «կոդ» նշանակում է համապատասխան live commit-ի աղբյուր և հասանելի GET, առանց արտադրական տվյալների գրանցման։ SQLite/PG սյունակներում «անցավ» նշանակում է ֆունկցիոնալ կամ DB հաստատում, «կոդ» նշանակում է աղբյուրի ստուգում։

| Հատկություն | Կարգավիճակ | SQLite | PG | Դիտարկիչ | Արտ. | Անվտանգություն / հայտնի սահման | Բետայի արգելք |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Ուսանողական անկախ գրանցում և պարտադիր email | VERIFIED WORKING | անցավ | անցավ | Chrome, մեկուսացված նամակ | անկախ՝ բաց, email՝ կազմաձևված | hash, մեկանգամյա token, ժամկետ, գաղտնաբառի համընկնում | Իրական առաքման վստահություն |
| Հին ուսանողի ակտիվացում և կապում | VERIFIED WORKING | անցավ | անցավ | Chrome | կոդ | roster ID, մեկանգամյա կապման կոդ, իրավասու դասախոս | Ոչ |
| Դասախոսի հայտ, հաստատում, ընդունում | VERIFIED WORKING | անցավ | անցավ | Chrome | հայտերն այժմ փակ | հին հաշիվների մուտք, հայտը պետք է հաստատվի | Եթե հրապարակային հայտերն անհրաժեշտ են |
| Դասախոսի, ուսանողի մուտք, logout, reset, revocation | VERIFIED WORKING | անցավ | անցավ | Chrome | պաշտպանված GET-եր՝ 401 | reset-ը չեղարկում է հին նստաշրջանները։ Իրական սարքերի լայն մատրից չի փորձարկվել | Ոչ |
| Super Admin սկզբնական հրավեր, MFA, recovery | VERIFIED WORKING | անցավ | անցավ | Chrome | `/admin` 200, 1 owner row | երկու ապացույց, առանձին session, step-up | Ոչ |
| Admin-ի 15 հիմնական բաժինների բացում և GET-եր | VERIFIED WORKING | անցավ | անցավ | Chrome, ներառյալ նեղ տեսք | կոդ, guest GET 401 | դերերի մերժում, իրական DB հաշվիչներ | Ոչ |
| Admin-ի create/update, assign, room terminate, logo, announcement, settings | PARTIALLY WORKING | անցավ հիմնականը | անցավ հիմնականը | Chrome | կոդ | XSS/Origin checks, audit, պահպանման թեստեր։ Բոլոր երկրորդային գործողությունները առանձին չեն կատարվել | Ոչ |
| Կազմակերպություն, դասախոս, դասընթաց, խումբ | VERIFIED WORKING | անցավ | անցավ | Chrome | 1 կազմակերպություն, 1 course mapping | լռելյայն private, ակտիվ և ոչ արխիվացված։ Scope-ը վերահսկվում է սերվերում | Ոչ |
| Enrollment հայտ, հաստատում և կրկնակի կանչեր | VERIFIED WORKING | անցավ | անցավ, G | Chrome | 0 ընթացիկ հայտ | approved/rejected վիճակներ, unique/link guards։ Բոլոր approve/cancel բախումները չեն չափվել | Ոչ |
| Անկախ ուսանողի solo, գրադարան և enrollment-ի բաց թողնում | VERIFIED WORKING | անցավ | անցավ, H | Chrome | կոդ | ընտրովի անդամակցություն, հանրային quiz grant | Ոչ |
| Անկախ ուսանողի live host, PIN/QR, guest և registered | VERIFIED WORKING | անցավ | անցավ, G | Chrome | 0 ստեղծված student live room | կոնկրետ quiz-ի թույլտվություն, միայն practice | Ոչ |
| Գրանցված private practice, երեք խաղային ռեժիմ և rematch | VERIFIED WORKING | անցավ | անցավ | Chrome | կոդ | 60-ի սահման, ավարտին միավոր, նոր քաղաքականությունում retry by mistakes սահմանափակվում է | Ոչ |
| Student Portal-ի մասնագիտական և անկախ բաժիններ | PARTIALLY WORKING | հիմնական հոսքեր | հիմնական հոսքեր | Chrome | կոդ / առանց session՝ 401 | արդյունքներ, leaderboard, practice, enrollment։ Էկրանի բոլոր դատարկ/սխալի վիճակները չեն ստուգվել | Ոչ |
| Guest Workspace և guest solo | VERIFIED WORKING | անցավ | անցավ, H | Chrome, շարժման կառավարում | կոդ | process restart-ից հետո guest solo-ն կորչում է | Հանրային հուսալիություն |
| Guest-ի classroom PIN/QR, հին cookie, incognito | VERIFIED WORKING | անցավ | անցավ | Pixel 7 Chrome profile և iPhone 15 WebKit profile | join UI 200, code parity | իրական Android/iOS սարք և արտադրական խաղ չեն փորձարկվել | Public rollout-ից առաջ մեկ վերահսկվող փորձ |
| Draft, հրապարակում, խմբագրում, unpublish և grant-եր | VERIFIED WORKING | անցավ | անցավ | Chrome | 8 published quiz, mapping-ը միայն ընթերցմամբ | անփոփոխ quiz version, հրապարակման և սենյակի առանձին թույլտվություն | Ոչ |
| Question Bank, ակադեմիական analytics | PARTIALLY WORKING | անցավ | անցավ | Chrome | 0 bank row, կոդ | նոր 023 սենյակներում անհատական հարցերի analytics չի արտադրվում | Հստակ հաղորդակցում |
| CSV/JSON՝ 8 հարցատեսակ | VERIFIED WORKING | անցավ | անցավ | իրական import/export/re-import | նոր CSV ձևանմուշը դեռ տեղական է | կապված schema errors, formula escaping, media URL-ը կախված է սեփականատիրոջ թույլտվությունից | Ոչ |
| Media upload, GIF, code և խառը պատասխաններ | PARTIALLY WORKING | անցավ | անցավ | Chrome, ներառյալ GIF | 1 ֆայլ DB-ում | signature/decode/size/ACL։ Տեսակների բոլոր զույգերի mobile ստուգումը ամբողջական չէ | Ոչ |
| Editable Answers, timeout և partial credit | VERIFIED WORKING | անցավ | անցավ, A–F/H | Chrome, WebKit | կոդ | ճիշտ revision, ուշ փորձի մերժում, մեկ անգամ հաշվարկ | Ոչ |
| Պաշտոնական և practice միավորների տարանջատում | VERIFIED WORKING | անցավ | անցավ, A–H | բազմադեր Chrome | 0 ranked student-live արդյունք, 0 guest պաշտոնական նստատեղ | միայն eligible ranked պատմություն և կապակցված roster ID | Gate-ը անցել է փորձարկված դեպքերում |
| Ամսական / բոլոր ժամանակների leaderboard, podium և share | VERIFIED WORKING | անցավ | անցավ | Chrome | կոդ | timezone, ընդհանուր rank/ties և իրավասություն | Ոչ |
| Fair Play՝ Off, Monitoring, Strict, clipboard և replay | VERIFIED WORKING | անցավ | անցավ | Chrome և WebKit | կոդ և historical events | դիտարկումներ, ոչ միավորի ավտոմատ պատիժ։ Արտաքին AI/extension հայտնաբերում չի երաշխավորվում | Ոչ |
| Արխիվ, վերականգնում, պաշտպանված ջնջում | PARTIALLY WORKING | կախվածությունների թեստեր | կախվածությունների թեստեր | հիմնական archive հոսք | կոդ | պատմություն պարունակող ուսանողի կախվածությունները պաշտպանված են։ Բոլոր entity-ների permanent-delete UI-ը առանձին չի կատարվել | Ոչ |
| Պատասխանների պահպանում ըստ նոր քաղաքականության | VERIFIED WORKING | անցավ | անցավ, A–H | Chrome | 023 դեռ տեղական է | նոր quiz-երի draft/answer ջնջում, durable scores, հին պատմության պահպանում | Այո, եթե հրապարակվում է որպես privacy փոփոխություն |
| Արտադրության 50–100+ միաժամանակյա օգտագործում | NOT VERIFIED | — | տեղական 500 | fixture-ներ | միայն սովորական telemetry | Render Free-ի համարժեք staging ու իրական ծանրության նմուշ բացակայում են | Այո |
| UI թեմաներ, հայերեն, responsive և reduced motion | PARTIALLY WORKING | — | — | Chrome և WebKit հիմնական հոսքեր | մուտքի էջերը 200 | ամեն էջի tablet/WCAG և սարքի երկարաժամկետ CPU ստուգում չկա | Ոչ |

Կայքի ներսում տեսանելիություն ունեցող Student Portal բաժինները՝ Overview, Library, Enrollment, Live Hosting, Practice, Results/Leaderboard և Settings։ Կազմակերպությունը, դասընթացն ու խումբը ցույց են տրվում Portal-ի workspace/enrollment տվյալներով։ Ամեն անվանում առանձին top-level route չունի։ [client/main.tsx](../../client/main.tsx#L109)

## 4. Email, մուտք և Super Admin

- Render-ի իրական `EMAIL_PROVIDER`-ը `gmail_api` է։ Կարգավորված են `GMAIL_USER`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`։ Վերջին դիտված լոգերում եղել է `gmail_oauth_ready`։ Հանրային `/api/account/capabilities` վերադարձրել է independent=true, lecturerApplications=false և email=true։ Ուղարկողի Inbox առաքումը և consent screen-ի Publishing/Verification կարգավիճակը այս տվյալներից չեն հաստատվում։ [Gmail API send](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send), [Google OAuth token expiry](https://developers.google.com/identity/protocols/oauth2#expiration)
- Gmail adapter-ի փորձարկումներն ընդգրկել են մեկ OAuth նորացում զուգահեռ պահանջների համար, 401-ից հետո մեկ նորացում, quota cooldown, revoked authorization և անորոշ ուղարկման դեպքում կրկնակի նամակից խուսափում։ Outbox-ը հաստատել է link-ի hostname-ը, fragment-ը, հաստատման endpoint-ը, դերային reset-ը և DB-ի մեկանգամյա վիճակի փոփոխությունը։ Այս աուդիտում իրական հասցեով նամակ չի ուղարկվել։ [server/account-email.ts](../../server/account-email.ts#L55), [tests/account-email.test.ts](../../tests/account-email.test.ts), [tests/gmail-email.test.ts](../../tests/gmail-email.test.ts)
- «Activate/Verify» բջջային խնդրի դիտված ախտանիշը Gmail-ից էջի չբացվելն էր։ Ներկայիս student registration նամակը նաև տալիս է բացվող հաստատման էջ և ձեռքով մուտքագրվող կոդ։ Email-ում գրված token-ը պահվում է որպես digest, իսկ ուսանողի գրանցման ավարտի համար ստուգվում է նաև գրանցման գաղտնաբառը։ Իրական Gmail հավելվածի link handler-ի պատճառը չհաստատվեց։ Ստուգվել են նմանակված հղումն ու ձեռքով հաստատումը, ոչ իրական առաքում։ [server/account-email.ts](../../server/account-email.ts#L116), [server/student-registration-links.ts](../../server/student-registration-links.ts#L41), [client/account-entry.tsx](../../client/account-entry.tsx#L42)
- Գաղտնաբառեր՝ salt-ով scrypt, 64 բայթ ածանցյալ և Node-ի ստանդարտ scrypt պարամետրեր։ Application session-ները opaque և hashed են։ Lecturer/student՝ 7 օր։ Admin՝ 8 ժամ բացարձակ, 30 րոպե անգործություն, 5 րոպե reauthentication-ի պատուհան։ Production cookie-ները HttpOnly/Secure, Admin-ը SameSite Strict է։ Email verification՝ լռելյայն 24 ժամ, reset՝ 30 րոպե, Admin setup՝ 30 րոպե։ [server/credentials.ts](../../server/credentials.ts#L15), [server/http.ts](../../server/http.ts#L66), [server/student-auth.ts](../../server/student-auth.ts#L7), [server/account-tokens.ts](../../server/account-tokens.ts#L5), [server/control-auth.ts](../../server/control-auth.ts#L13)
- Admin setup-ը առանձին verified inbox + տեղական մեկանգամյա կոդ + գրանցվող TOTP է։ Հաստատված է մեկ owner row։ Վերականգնման կոդերն օգտագործվում են մեկ անգամ։ Սովորական դասախոսի Admin գործողությունները և Admin-ով դասախոսի room socket-ը մեկուսացված միջավայրում մերժվել են։ Գործող owner-ի password/TOTP-ը չի փոխվել։ [server/control-auth.ts](../../server/control-auth.ts#L67), [server/control-routes.ts](../../server/control-routes.ts#L85), [tests/control-center.test.ts](../../tests/control-center.test.ts)
- Email-ի գործերն սպասարկվում են հավելվածի նույն գործընթացում։ Նամակների հերթը գործընթացում է, սահմանափակ զուգահեռությամբ։ `202`-ը հաստատում է խնդրանքի ընդունումը, Gmail-ը կամ Inbox-ը պետք է գնահատել առանձին։ [server/account-email.ts](../../server/account-email.ts#L77)

## 5. Անվտանգություն և ակադեմիական միավորներ

| Հսկողություն | Ապացույց և սահման |
| --- | --- |
| Առանց դերի / IDOR / cross-lecturer | Տեղական թեստերում այլ ուսանող, հյուր, այլ դասախոս և սովորական դասախոսը մերժվել են ոչ իրենց quiz, enrollment, media, room և Admin գործողություններում։ Արտադրական հանրային GET-երը վերադարձրել են 401՝ Admin overview-ի, Student home-ի և Lecturer dashboard-ի համար։ Բոլոր ID-ների միջդերային մատրիցը չի փորձարկվել։ [server/http.ts](../../server/http.ts#L400), [server/student-staff-routes.ts](../../server/student-staff-routes.ts#L27) |
| Origin/CSRF, XSS, injection | Պարտադիր նույն Origin փոփոխող API request-ի համար, strict schema/parameterized SQL, React escaped text, iframe արգելք։ Ֆիկտիվ announcement HTML-ը մնացել է տեքստ։ SQL-ի schema/table identifier-ները հիմնականում տվյալ կոդից են կամ վավերացվում են։ Չի իրականացվել արտաքին ներթափանցման թեստ։ [server/http.ts](../../server/http.ts#L391), [server/db.ts](../../server/db.ts#L23), [tests/classroom.spec.ts](../../tests/classroom.spec.ts#L2096) |
| Cookie, enumeration և վերադարձ | Նոր հաջող մուտքը փոխում է session token-ը։ Reset/suspension-ը չեղարկում են համապատասխան session-ները։ Գրանցման և forgot/resend պատասխաններն ընդհանուր են, rate limit կա ըստ IP-ի և կախված հոսքից՝ ըստ email/token-ի։ App-ը պահում է միայն hash-եր։ Rate-limit վիճակը մեկ գործընթացում է, իսկ լրիվ timing/abuse review-ը մնում է առանձին։ [server/http.ts](../../server/http.ts#L132), [server/student-routes.ts](../../server/student-routes.ts#L55), [server/account-lifecycle.ts](../../server/account-lifecycle.ts#L175) |
| Socket.IO | Origin և room/role handshake, ապա DB/room նստատեղի ստուգում։ Առավելագույն փաթեթը 8,192 բայթ է։ Answer draft-ում revision/ժամկետ, per-socket budget, integrity-ում primary socket, event ID/sequence և dedup։ Admin գործողություններն HTTP-ով են։ [server/index.ts](../../server/index.ts#L88), [server/index.ts](../../server/index.ts#L250), [server/socket-security.ts](../../server/socket-security.ts) |
| Պաշտոնական միավոր | Խմբային leaderboard-ն ընտրում է միայն ժամանակաշրջանով համապատասխան, ավարտված, վավեր ranked արդյունքը և յուրաքանչյուր assignment/student-ի առաջին eligible փորձը։ Student-hosted սենյակները unranked են, guest solo-ն ու registered practice-ն առանձին են։ Unique պահված արդյունքը նույն գործարքում է։ Load A–F/H-ում կրկնակի finish-ը երկրորդ արդյունք չի ստեղծել, իսկ G/H practice-ը պաշտոնական միավոր չի գրել։ [server/academy.ts](../../server/academy.ts#L169), [server/student-live.ts](../../server/student-live.ts), [server/game.ts](../../server/game.ts#L746) |
| Accuracy և Fair Play | Տրված 1,000 բազային առաջադրանքում 1/3 = 333, 2/3 = 667, 3/3 = 1,000։ Սխալ ընտրանքի բաժինը հանվում է, արդյունքը սահմանվում է 0–1, և կլորացումը մեկ անգամ է։ Speed Based պահպանում է ժամանակային գործակիցը։ Partial-ը չի մտնում fully correct/streak։ Poll-ը չգնահատվող է։ Fair Play իրադարձությունները չեն ազդում միավորների վրա։ [shared/model.ts](../../shared/model.ts#L424), [server/ranking.ts](../../server/ranking.ts), [tests/core.test.ts](../../tests/core.test.ts#L803) |
| Upload և headers | PNG/JPEG/WebP/GIF signature, native decode, լռելյայն 3 MiB input/output, առավելագույն 100 frame և 12M decoded pixels, երկու միաժամանակյա decode, 4 վայրկյան timeout։ Production GET-ում առկա են CSP, HSTS, nosniff, Frame Deny, Referrer-Policy և Permissions-Policy։ [server/media-import.ts](../../server/media-import.ts#L8), [server/index.ts](../../server/index.ts#L67) |
| Կախվածություններ և գաղտնիքներ | NPM alert-ների քանակը 0 էր թե runtime-only, թե ամբողջ tree-ի համար։ Հասանելի Git refs-ում ստուգված env, private key, backup, SQLite անունների ու տարածված credential pattern-ների որոնումը արժեքներ չարտածեց և թեկնածու չգտավ։ Սա համընդհանուր secret scanning կամ supply-chain երաշխիք չէ։ |

Guest joining-ի նախկին սխալի հաստատված կոդային նախապայմանն այն էր, որ հաշվի ուղին կանխարգելում էր բաց սենյակ մուտքը, եթե սեսիան չէր համապատասխանում խմբին։ Ներկայիս `/join`-ը guest ընտրության դեպքում չի փոխանցում student cookie-ն որպես դասարանային նույնականացում։ Quiz-ի public grant-ը և տվյալ խաղի guest կարգավորումը ստուգվում են առանձին։ Մեկուսացված Chromium և WebKit փորձերը ներառել են PIN, QR-ից նախալրացված ուղի, թարմ context, անվավեր և հին cookie, չհաստատված ուսանող, գործող session ու restricted սենյակ։ Հին production դեպքի յուրաքանչյուր կոնկրետ սարքի պատճառը վերարտադրելու տվյալներ չկային։ [server/http.ts](../../server/http.ts#L488), [server/game.ts](../../server/game.ts#L109), [tests/classroom.spec.ts](../../tests/classroom.spec.ts#L2457)

## 6. PostgreSQL-ի իրական վիճակը

Չափումներ՝ անմիջական Neon endpoint-ից, նույն read-only snapshot-ում։ Չափերն ըստ PostgreSQL-ի ֆունկցիաների են և billing usage չեն։ Index/constraint audit-ը հիմնվել է catalog-ի վրա։

| Չափում | Արդյունք |
| --- | ---: |
| PostgreSQL տարբերակ | 18.7 |
| Database size | 15,785,984 բայթ · 15.05 MiB |
| App schema՝ աղյուսակներ և ինդեքսներ | 5,570,560 բայթ · 5.31 MiB |
| Աղյուսակներ / ինդեքսներ / միգրացիաներ | 64 / 130 / 22 |
| Primary key / unique constraint / foreign key | 64 / 18 / 84 |
| Չվավերացված FK / դիտված lock wait | 0 / 0 |
| FK-ի համար առանձին առաջատար ինդեքս չգտնված | 25 |
| `max_connections` / տվյալ բազայի միացումներ | 901 / 2, այդ թվում աուդիտի կապը |
| Active SQL | 1, այդ թվում ստուգող հարցումը |
| Mac→Neon կապի բացում / `SELECT 1` | 1,148ms / 8 տաք հարցում՝ 161–196ms |
| Դասախոսի աղյուսակի գրառումներ | 3, այդ թվում 1 demo row։ Production մուտքի աղբյուրն այն բացառում է։ |
| Ուսանողներ / չարխիվացված / email-հաստատված account | 204 / 201 / 1 |
| Կազմակերպություններ / դասընթացներ / խմբեր / անդամակցություն | 1 / 13 / 16 / 202 |
| Quiz / published / ընթացիկ quiz հարցեր | 14 / 8 / 134 |
| Խաղեր / ավարտված / արդյունքներ | 37 / 34 / 351 |
| Պաշտոնական կապակցված գնահատված արդյունքներ | 279 |
| Մասնակիցներ / անհատական պատասխաններ | 352 / 3,974 |
| Fair Play հին/նոր գրառումներ / մեդիա | 130 / 141 / 1 |
| Գործող Super Admin / guest in ranked / ranked student-hosted արդյունքներ | 1 / 0 / 0 |

**Նույնանուն պատմական թեկնածուներ.** Միևնույն owner-ի և նորմալացված անվան 27 խումբ՝ 54 տող։ Այդ 54-ն ունեն անդամակցության հետք, 53-ը՝ արդյունք, 0-ը՝ կապակցված գրանցված ինքնություն։ Արտաքին import identity-ի աղյուսակը դատարկ է։ Տվյալները չեն հաստատում, որ դրանք սխալ կրկնօրինակներ են։ Առանց provenance-ի որևէ մեկին միաձուլման կամ ջնջման համար ընտրելն ապահով չէ։ Կազմակերպության կապ չունի 12 course row (քանակում ներառված են հին և ծառայողական դասընթացները)։ Առկա course→organization կապի համար բացակայող դասախոսի assignment չկա։

**Բազայի կառավարում.** Օգտագործված credential-ը superuser չէ, բայց DB role-ն ունի schema CREATE, role creation և աղյուսակների DML/TRUNCATE/trigger արտոնություններ։ Աուդիտի գործարքն իր մակարդակում միայն ընթերցման էր։ App-ի գաղտնիքները պետք է պահվեն միայն Render-ում, հետագայում migration role-ը տարանջատել runtime role-ից և սեփական աուդիտի համար սահմանել reader։ [server/db.ts](../../server/db.ts#L94), [Neon connections](https://neon.com/docs/connect/connect-from-any-app)

**Հերթ և հարցումներ.** `max=1` pool, ընդհանուր FIFO և schema advisory lock-ը դեռ առկա են։ Leaderboard-ը պատմական eligible results-ի window query է, իսկ որոշ overview/group հաշվարկներ օգտագործում են կրկնվող scalar ենթահարցումներ։ Student overview-ում խմբերից յուրաքանչյուրի համար մի քանի leaderboard query կա։ `practice.state`-ը կարդում է սենյակի հարցերն ու ավարտված կամ live գրառումները ըստ փուլի։ Media retrieval-ն այժմ DB bytea read է։ 25 FK ինդեքսների բացակայությունն արձանագրվել է որպես աճի ժամանակ ստուգվող ցուցակ, ոչ որպես չափված production դանդաղում։ Օրինակներ՝ `assignments.quiz_id`, `games.version_id`, `control_events.actor`, `answer_drafts(game_id, participant_id)`։ Միայն pool-ի չափը փոխելը չի վերացնում ընդհանուր lane-ը և lock-ը։ [server/async-store.ts](../../server/async-store.ts#L18), [server/db.ts](../../server/db.ts#L38), [server/academy.ts](../../server/academy.ts#L169), [server/student-portal.ts](../../server/student-portal.ts#L54)

## 7. Load թեստեր և կշռադատված տարողունակություն

A–F և H՝ Apple M5 Mac, 10 միջուկ, 16 GB RAM, Node 24, մեկ ByteRival գործընթաց, նույն `pg` pool=1/FIFO/advisory lock, loopback PostgreSQL 19 beta և ժամանակավոր `qa_load_` սխեմա։ Արտադրությունն ունի PostgreSQL 18.7 և ցանցով կապ։ Գործընթացը CPU/RAM քվոտայով սահմանափակված չէր։ Մասնակիցները Socket.IO թեթև հաճախորդներ էին՝ առանձին թեստային IP bucket-ներով։ Թեստային header-ը գործում է տվյալ fixture server-ի վրա։ NAT-ից միացող մեկ հանրային IP-ի վիճակը աղյուսակը չի չափում։

Յուրաքանչյուր դասարան վարել է 10 հարց։ Հարցերում սպասվել է authoritative active վիճակին, ուղարկվել են երկու տարբերակ և մեկ նույնական կրկնություն, գրանցվել է թեթև integrity telemetry, ստուգվել են reconnect-ի draft-ը, ուշ թարմացման մերժումը և կրկնակի ավարտը։ Բեռը կարճ, համաժամանակյա հերթափոխերով էր։ Վերջնական ընտրանքները ստուգվել են DB-ում մինչև ավարտը, հետո պատասխանների մնացորդը 0 էր՝ նոր retention քաղաքականությամբ։ Արդյունքներն ու դասարանի cumulative board-ը համեմատվել են հաշվարկված միավորների հետ։

| Սցենար | Դասարան × մարդ | Միացել / մերժում / չնախատեսված անջատում | Ստուգված պատասխաններ / արդյունքներ | ACK p50/p95/p99, ms | Fair Play p95, ms | DB / FIFO p95, ms | CPU մեկ միջուկի միջին % | Peak RSS MiB | Կապեր |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 1 × 10 | 10 / 0 / 0 | 100 / 10 | 25/28/28 | 23 | 4.4 / 7.6 | 2.2 | 161 | 2 |
| B | 1 × 50 | 50 / 0 / 0 | 500 / 50 | 24/26/26 | 25 | 3.9 / 9.2 | 2.3 | 195 | 2 |
| C | 1 × 60 | 60 / 0 / 0 | 600 / 60 | 25/28/29 | 27 | 3.6 / 9.5 | 2.2 | 197 | 2 |
| D | 1 × 100 | 100 / 0 / 0 | 1000 / 100 | 24/26/31 | 31 | 3.2 / 18.2 | 2.5 | 258 | 2 |
| E | 5 × 50 | 250 / 0 / 0 | 2500 / 250 | 21/27/28 | 26 | 2.1 / 23.3 | 3.8 | 318 | 2 |
| F | 10 × 50 | 500 / 0 / 0 | 5000 / 500 | 32/57/62 | 36 | 1.9 / 45.5 | 6.3 | 335 | 2 |
| H | 1 × 50 | 50 / 0 / 0 | 500 / 50 | 25/27/27 | 25 | 3.3 / 20.3 | 3.4 | 244 | 2 |

- **A–F/H.** Աղյուսակի կայունության թիրախը ACK p95 < 500ms էր։ Բոլոր փուլերում HTTP/answer սխալներն ու կրկնակի վերջնական արդյունքները՝ 0, չնախատեսված disconnect՝ 0։ A/B/C/D՝ 2, E՝ 10, F՝ 20 և H՝ 2 նպատակային reconnect։ Խաղացողներից ամեն փուլի առաջին և վերջին պահպանված մուտքի միջև տարբերությունը p95-ով 0–2ms էր այս համաժամանակյա loopback փորձերում։ Speed scoring-ի հաշվարկը համընկել է սերվերի գրանցած մուտքի ժամանակի հետ։ Browser և իրական ցանցի ճշգրտությունը դրանից չի հետևում։
- **G.** 50 հաշիվ, 50 verification, 50 login, մրցակցող enrollment և approval կանչեր, 3 միաժամանակյա student-hosted սենյակ։ 38 գրանցված + 12 հյուր։ Պահպանվել են 38 practice score, 0 անհատական պատասխաններ և 0 պաշտոնական միավոր։ 50 կրկնակի verification, enrollment և approval ստուգվել են։ Practice admission p95 36ms, answer p95 27ms, DB p95 0.73ms, FIFO p95 292ms, peak RSS 203 MiB, CPU 250.7% մեկ միջուկի հաշվարկով։ Սա նույն գործընթացում ծառայության կանչերի փորձն է՝ առանց HTTP/Socket.IO հեռարձակումների։ Հետևաբար HTTP/Sockets disconnect-ը G-ի համար կիրառելի չափում չէ։ Registration p95 291ms, verification 600ms, login 300ms, հայտ 416ms, approval 190ms։
- **H.** 50 պաշտոնական խաղացողի հետ միաժամանակ 6 անկախ login և սպասող enrollment, 6 registered solo և 6 anonymous solo ավարտ։ Պաշտոնական 50 արդյունքը համընկել է անկախ հաշվարկին, իսկ practice-ի արդյունքը պահպանվել է իր բաժնում։
- **Տեղական առավելագույնը.** Մեկ սենյակում 100, 10 սենյակում՝ 500 միաժամանակյա պաշտոնական մասնակցով։ Արտադրական հաստատված առավելագույն բացակայում է։ 1,000 չի փորձարկվել։

| Թիրախ | Չափված | Գործող Render-ի գնահատում և հաջորդ gate |
| --- | --- | --- |
| 50 | A/B/H, այդ թվում mixed | Սկսել 50-ով staging-ում՝ նույն plan/Neon/region, shared NAT, Gmail burst, ամբողջ դասի տևողություն, reconnect և warm/cold չափումներով։ |
| 100 | D, մեկ սենյակ | Սա պաշտոնական room cap-ն է։ Հաստատել նույն հոսքում հեռադրության ծավալը, իրական ցանցը և 512 MiB սահմանը։ |
| 250 | E, հինգ դասարան | Առաջինը չափել ընդհանուր DB lane-ի սպասումը և shared-IP limiter-ը։ Եթե SLO չի անցնում, առանձնացնել play traffic-ը auth/analytics-ից և փորձարկել ավելի հզոր մեկ instance։ |
| 500 | F, տասը դասարան | Տեղական 335 MiB և ACK p95 57ms՝ մեկ process-ում։ Քվոտայով parity, DB ցանց, կրթական peak և failover չեն հաստատվել։ Նախ ենթակառուցվածքային փորձ, հետո ցանկացած ծավալային պարտավորություն։ |
| 1,000 | Չփորձարկված | Նախ սահմանել միևնույն room-ի մեկ authority և տարբեր սենյակների partitioning, broadcast/Socket restart coordination և DB-ով չափված queue։ Հետո կրկնել 500→1,000 աստիճանը staging-ում։ |

Render Free-ը ունի 0.1 CPU և 512 MB, գործընթացի մեկ instance։ Տեղական միջին CPU-ն ներառում է հարցերի countdown սպասումը և չի չափում Render-ի quota burst-ը։ G-ում scrypt-ի զուգահեռ աշխատանքն արդեն օգտագործել է մեկից ավելի միջուկ։ F-ում DB query p95-ը 1.9ms էր, բայց ընդհանուր հերթը՝ 45.5ms։ Սա հերթի և աշխատանքների խառնուրդի իրական նշան է։ Production Mac→Neon 161–196ms չափումը Render→Neon չափում չէ։ [Render Compute Plans](https://render.com/docs/compute-plans)

Redis հիմա պարտադիր չէ։ Room ownership-ի, cross-instance presence/rate limits-ի կամ restart-tolerant guest run-ի պահանջի դեպքում համեմատել Redis adapter-ը և durable room state-ը՝ պիլոտից հետո։ Media-ն հիմա պետք չէ տեղափոխել միայն Render-ի ephemeral filesystem-ի պատճառով։ Այն DB-ում է։ Object storage-ը դիտարկել, երբ media պահպանումը, cache/egress-ը կամ decode-ի սպասումը դառնում են չափելի սահմանափակում։

## 8. Արտադրական ենթակառուցվածք և վերականգնում

**Render.** Ohio, Free, մեկ instance։ Build՝ `npm ci --include=dev && npm run build`, start՝ `npm start`, health՝ `/api/health`, auto-deploy անջատված։ Live health՝ HTTP 200/ok, առաջին նմուշը՝ 313ms։ Հաջորդ public GET-երը 169–194ms էին։ Սա տաք հասանելիության նմուշ է, ոչ սառը մեկնարկի չափում։ Render Free-ը կարող է քնել 15 րոպեից հետո, մոտ մեկ րոպեում վերագործարկվել և կորցնել տեղական ֆայլային փոփոխությունները։ WebSocket հաղորդագրությունները ակտիվություն են հաշվվում։ [Render Free սահմաններ](https://render.com/docs/free)

**Render-ի 24-ժամյա telemetry.** 2026-12-09 13:23-ից մինչև 2026-12-10 13:23, 300 վրկ դույլերով։ CPU-ն ունեցել է 78 նմուշ՝ միջին 0.00138, p95 0.00178, առավելագույն 0.00785՝ API-ի `cpu` միավորով։ Memory՝ 102 նմուշ, միջին 89.6 MiB, p95 135.7 MiB, առավելագույն 168.0 MiB։ `http-requests` API-ն այս ստուգման համար արժեքներ չի տվել։ Լոգերի նմուշում տեսանելի էր Gmail OAuth startup-ը։ Render Events-ի վերջին 72 ժամը ցույց տվեց երեք build և երեք deploy start/end զույգեր, restart իրադարձություն չվերադարձրեց։ Սա ներառում է հրապարակման տեսանելի իրադարձությունները։ Գործընթացի բոլոր restart-երի, 5xx-ի և cold-start-ի ամբողջական audit trail-ը չի հաստատվում։ [Render CPU API](https://api-docs.render.com/reference/get-cpu)

**Neon.** Endpoint-ի region նշումը `us-east-2` է, նույն լայն տարածաշրջանում՝ Render Ohio-ի հետ։ DB-ի չափը/կապերը հաստատվել են SQL-ով։ Neon plan-ի իրական հաշիվը, compute/egress quota-ն և restore window-ի իրական կարգավորումը չեն ստուգվել կառավարման վահանակից։ Եթե օգտագործվում է Free-ը, մատակարարի հրապարակված history պատուհանը 6 ժամ է՝ մինչ 1 GB պատմության սահմանով։ [Neon history window](https://neon.com/docs/postgres/backup-restore/history-window), [Neon plans](https://neon.com/docs/introduction/plans)

**Վերականգնման փաստացի ապացույց.** 2026-12-07-ի տեղական ապահով dump-ը (մոտ 18:00 Երևանի ժամով, միգրացիա 021) գտնվել է և checksum-ը կրկին համընկել է։ Դրանով նախկինում հաստատվել են 55 աղյուսակ, 506 սահմանափակում, 115 ինդեքս և 023-ին նախորդող միգրացիայի rehearsal-ը։ Պահուստն արդեն չի ընդգրկում 022-ից հետո գործող գրառումները կամ այսօրվա 64 աղյուսակի ամբողջ վիճակը։ Նոր ամբողջական պահուստի ավտոմատ թույլտվության ստուգումը մերժել է արտադրական զգայուն տվյալների պատճենումը։ Սեփականատերը ընտրել է օգտագործել նախորդ վերականգնման ապացույցը։ Նոր պատճեն, պահուստից նոր ներմուծում կամ live restore չի կատարվել։

Պահուստի հաստատված SHA-256՝ `ea16c258dc092852b8bc6ca73030e76de24471f081f6c5e32e4c94297ee46ab0`։ Գործող RPO/RTO չեն չափվել և պարբերական backup schedule/retention չի հաստատվել։ Առաջարկվող մեկնարկային նպատակ՝ օրական պահուստ, վերջին անվտանգ վերականգնման կետ ≤24 ժամ, և մեկուսացված restore rehearsal ≤60 րոպե։ Թիրախները միայն փորձարկումից հետո դառնան պարտավորություն։ [Գործարկում և վերականգնում](../../DEPLOYMENT.md)

## 9. Թեստերի ապացույց և ինտերֆեյս

| Հավաքածու | Արդյունք |
| --- | --- |
| SQLite ամբողջ unit/integration | 64/64, 8 ֆայլ, մոտ 2.7–2.8 վրկ, skip 0 |
| PostgreSQL ամբողջ unit/integration | 64/64, 8 ֆայլ, մոտ 5.2–5.4 վրկ, skip 0 |
| Նախնական ամբողջ Chromium E2E | 12/12 SQLite (4.6 րոպե) և 12/12 PostgreSQL (4.8 րոպե) |
| Թեկնածուի լրացուցիչ CSV/JSON և Admin ստուգում | Երկու թիրախային սցենար՝ յուրաքանչյուր backend-ում։ CSV հարցատեսակների թեստը նորն է։ Admin սցենարը ընդլայնվել է մինչև 15 բաժնի owner/anonymous ստուգում։ |
| WebKit iPhone 15 profile | 2/2՝ stale-session guest/editor flow և Strict Monitoring, մոտ 1.1 րոպե |
| Typecheck, lint, արտադրական build | Անցել են |
| npm audit | 0 հրապարակված խոցելիություն աուդիտի պահին, ներառյալ build/dev կախվածությունները |
| Ծածկույթի տոկոս | Չի հաշվարկվել։ Repo-ում Vitest coverage provider տեղադրված չէ։ |

Փորձարկված browser հոսքերը ներառել են գրանցում, կապում և password reset, խմբի հայտ/approval, դասախոսի պաշտոնական խաղ, guest join, student live practice, Admin կազմակերպության ստեղծում/վերագրում, և Fair Play։ Որոշ հիմնական էջեր ստուգվել են 390px, Pixel 7/iPhone 15 profile-ով, հայերեն/անգլերեն և reduced-motion պարամետրերով։ Production Admin-ի protected GET ստուգումից հետո տվյալ owner-ի անձնական գործառույթներ չեն գործարկվել։ Control Center-ի երկրորդական գործողությունների մասը դեռ պահանջում է click/persistence թեստ։ Չի կատարվել նաև ամբողջ WCAG audit, սարք առ սարք tablet մատրից կամ երկարատև animation CPU/GPU պրոֆիլավորում։

Aurora-ն stop է անում loop-ը unmount-ի և շարժման անջատման դեպքում։ Տեսանելիության ազդանշաններն ու pause կոճակը թեստավորվել են հիմնական hero-ի համար, անկախ gameplay ժամկետից։ Quiz եւ Admin media-ն պահվում է PostgreSQL-ում։ Դասարանի browser թեստում մեդիան կարդացվել է app restart-ից հետո։ Իրական Render redeploy-ը չի գործարկվել։ [client/aurora.tsx](../../client/aurora.tsx#L14), [server/media-import.ts](../../server/media-import.ts#L42)

### CSV և JSON ձևաչափը

[Ներբեռնել բոլոր ութ տեսակներով CSV](../../public/examples/quiz-all-types.csv)։ Իրական խմբագրիչում ֆայլը ներմուծվել, պահվել, արտահանվել և նոր quiz-ում կրկին ներմուծվել է։ JSON-ով կրկնվել է բոլոր ութ տեսակների տվյալների վերադարձը։ Թեստը համեմատել է տեսակը, տեքստը, snippet-ը, միավորները, ընտրանքների ID/ճիշտ դրոշները և structured կաղապարը։ Խաղային բոլոր տեսակներն ունեն առանձին unit/E2E ապացույցներ, բայց յուրաքանչյուր տեսակի բոլոր խմբագրման, վերամիացման և մեդիա համադրությունները չեն գործարկվել։

CSV header-ները՝ `question_id, question, type, seconds, points, interaction_json, topic, tags_json, difficulty, mode, shuffle, language, code, image, image_alt, caption`, ապա յուրաքանչյուր `N=1…6` համար `answer_N, answer_N_id, answer_N_code, answer_N_image, answer_N_alt, answer_N_caption`, վերջում `correct, explanation`։ `correct`-ը ընտրանքների 1-ից համարակալված դիրքերն է՝ `|` բաժանարարով։ Poll-ում և structured տեսակներում դատարկ է։ `tags_json`-ը JSON string array է։ Media հղումը data export-ի մեջ URL է, ֆայլերի արխիվ չի ստեղծվում։

| `type` | `interaction_json` և ընտրանքներ |
| --- | --- |
| `single, boolean, code` | Դատարկ JSON դաշտ, մեկ ճիշտ պատասխան։ Boolean՝ 2 ընտրանք։ Code՝ հարցի կամ պատասխաններից մեկի snippet։ |
| `multiple` | Դատարկ JSON դաշտ և առնվազն 2 ճիշտ դիրք։ |
| `poll` | Դատարկ JSON դաշտ, առնվազն 2 ընտրանք և դատարկ `correct`։ |
| `puzzle` | `{"kind":"puzzle","items":[{"id":"a","text":"First"},{"id":"b","text":"Second"}],"sequences":[["a","b"]]}` |
| `typed` | `{"kind":"typed","accepted":["1010"],"caseSensitive":true,"collapseSpaces":false}` |
| `match` | `{"kind":"match","left":[{"id":"a","text":"A"},{"id":"b","text":"B"}],"right":[{"id":"x","text":"X"},{"id":"y","text":"Y"}],"pairs":[["a","x"],["b","y"]]}` |

Վերջին երեք տեսակներում answer_1…6 դաշտերը դատարկ են։ Հին փաստացի սխալի տեքստը ստացել է schema-ն, երբ տեսակը չէր համընկնում JSON-ի kind-ի կամ answer սյունակների հետ։ Թեստում բացակայող `interaction_json`-ը վերարտադրվել է։ Այժմ այդ դեպքը ցույց է տալիս տողի համարը, խնդրահարույց սյունակը և CSV ձևանմուշը։ [shared/model.ts](../../shared/model.ts#L53), [client/editor.tsx](../../client/editor.tsx#L1284)

## 10. Գաղտնիության և տվյալների կառավարման վիճակը

- Պահվում են roster ID, ինքնության կապեր, պաշտոնական արդյունքներ, quiz տարբերակներ և վարչական audit։ Անկախ user-ի և պաշտոնական roster-ի ինքնությունները կապվում են միայն հաստատված գործողությամբ։ Անվան համընկնումը մենակ միաձուլման հիմք չէ։
- Գործող 022-ում ավարտված խաղերի 3,974 անհատական պատասխաններն ու դրանց ժամանակները պահվում են։ 023-ը միայն նոր սենյակների համար հաշվարկից հետո նույն գործարքում մաքրում է ընտրություններն ու draft-երը։ Նորից բացված հին game analytics-ը շարունակում է օգտագործել հին ռեժիմը։ Հյուրի վերջնական podium-ն ու արդյունքը նոր ռեժիմում կարճաժամկետ են։ Գործող բազայի պատմությունը չի մաքրվել։ [migrations/023_answer_retention.sql](../../migrations/023_answer_retention.sql), [server/game.ts](../../server/game.ts#L746)
- Fair Play v2-ի ավարտված սենյակների համար գործում է լռելյայն 90 օրվա մաքրումը։ Հին integrity իրադարձությունները այդ ընթացակարգում ներառված չեն։ Ավելին, account/roster, վարչական audit, հին game answers և media-ի համընդհանուր պահպանման ժամկետ հաստատված չէ։ [server/integrity-delivery.ts](../../server/integrity-delivery.ts#L90)
- Հյուրի session-ը և solo խաղը սահմանափակված են ժամկետով ու պահվում են RAM-ում։ Դասասենյակին տրված room cookie-ն ապրում է առանձին և restart-ից հետո կարող է շարունակել ծառայել՝ եթե համապատասխան DB նստատեղը և սենյակը մատչելի են։ [server/guest-practice.ts](../../server/guest-practice.ts#L13), [server/http.ts](../../server/http.ts#L488)
- Բետայից առաջ հրապարակել հայերեն/անգլերեն պարզ privacy notice՝ ինչ է պահվում, ով է տեսնում, ինչ ժամկետով, ինչպես է ուսանողը խնդրում ուղղում/արտահանում/ջնջում և ինչպես է պատասխանում օպերատորը։ Սահմանել նաև հյուրի, դասարանի և գաղտնի integrity տվյալների տարբեր retention կանոններ։ Սրանք կառավարման առաջարկներ են։

## 11. Գտածոներ և առաջնահերթություն

Ստուգված դեպքերում P0 մակարդակի չարտոնված մուտք, ճիշտ պատասխանի վաղ արտահոսք կամ պաշտոնական գնահատականի խախտում չի վերարտադրվել։ Դա արտաքին penetration test կամ անթերի անվտանգության հավաստագիր չի նշանակում։

| ID | Խստություն | Վիճակ, ապացույց և վերարտադրում | Գործողություն / ծավալ | Արգելք |
| --- | --- | --- | --- | --- |
| BR-01 | P1 | Live `66ad541` և միգրացիա 022, տեղական `8423344` և 023։ Համեմատել Render API-ի `live.commit.id`-ը, GitHub ref-ը և DB ledger-ը։ | Ստուգված SHA-ի սահմանափակ հրապարակում՝ թարմ restore proof-ից և owner review-ից հետո։ Միջին։ | Այո՝ նոր privacy խոստման համար |
| BR-02 | P1 | Render Free single instance, idle/cold-start և quota, համարժեք staging-ի ծանրության ընդունման տվյալներ չկան։ Տեղական F-ի RAM և queue տարբեր են իրական host-ից։ | Կրկնել 50/100-ը Render-equivalent մեկուսացված staging-ում, 20–40 րոպե իրական pacing-ով, shared IP-ով և երկուսի reconnect-ով։ Միջին։ | Այո |
| BR-03 | P1 | Վերջին հաստատված dump-ը 021-ից է։ SHA match-ը հաստատվեց, 022 production վիճակի թարմ restore ապացույց չկա։ | Նախքան rollout ստեղծել և մեկուսացված վերականգնել վերջին snapshot-ը, ապա չափել RPO/RTO։ Միջին։ | Այո |
| BR-04 | P1 | Production OAuth startup-ը լավ է և public student signup բաց է։ Այս աուդիտը միայն outbox օգտագործեց։ Queue-ն գործընթացի RAM-ում է, restart-ի պահին չուղարկված աշխատանքը չի պահվում։ [server/account-email.ts](../../server/account-email.ts#L77) | Սահմանել առաքման հերթի/խափանման չափում, retry-ի և resend-ի հստակ UX։ Նախքան լայն signup-ը հաստատել համաձայնեցված inbox-ին իրական link-ը և վերադարձը։ Միջին։ | Այո՝ լայն գրանցման համար |
| BR-05 | P1 | Runtime credential-ը ունի ավելի լայն արտոնություններ՝ CREATE/schema, TRUNCATE/DELETE, CREATE ROLE։ SQL `has_schema_privilege` և `role_table_grants` հաստատեցին։ | Տարանջատել read/write runtime-ը, migration owner-ը և read-only audit role-ը։ Առաջինը migration path-ը անվտանգ տեղափոխել փուլերի։ Միջին։ | Անվտանգության gate |
| BR-06 | P2 | Ընդհանուր FIFO, 1 կապ, schema advisory lock և մեծ հարցերի համակողմ DB աշխատանք։ F-ի queue p95 45.5ms, G-ում 292ms, նույն չափումներում DB p95-ը զգալիորեն ցածր էր։ [server/db.ts](../../server/db.ts#L38) | Սկզբում ավելացնել queue/DB/latency չափիչներ, batch read և query plans։ Հետո tests-ով առանձնացնել կարդալու lane և session-level write coordination։ Բարձր։ | Բարձր բեռի համար |
| BR-07 | P2 | Նույն IP-ին `POST /join` 125/րոպե։ Shared classroom NAT-ի վրա միաժամանակյա նորերի 125-ից ավել զանգերի մերժումը բխում է limiter-ից։ Լաբորատորիայում յուրաքանչյուր օգտատեր տարբեր IP bucket-ում էր։ [server/http.ts](../../server/http.ts#L501) | Մեկուսացված NAT փորձ, IP+PIN/session rate policy՝ պահելով սխալ PIN-ի պաշտպանությունը։ Միջին։ | 250+ նույն ցանցի համար |
| BR-08 | P2 | 25 FK-ի առաջատար ինդեքս չկա։ Student/group overview-ի կարդալու կրկնվող հարցումներ, պատմական մեծ read/export։ [server/student-portal.ts](../../server/student-portal.ts#L54) | Օգտագործել representative data/EXPLAIN, ընտրել միայն չափված ինդեքսները և լիարժեք pagination։ Միջին։ | Ոչ՝ այսօրվա ծավալով |
| BR-09 | P2 | Guest solo-ն կորցնում է run-ը process restart-ի ժամանակ և վերադարձը հնարավոր չէ։ Սա bounded RAM ուղին է։ [server/guest-practice.ts](../../server/guest-practice.ts#L74) | Բացատրել session-ի ավարտի UX-ը։ Durable guest state դիտարկել միայն production restart չափումից հետո։ Փոքրից միջին։ | Ոչ միայնակ |
| BR-10 | P2 | Նույնանուն 54 ակտիվ գրառումներից 53-ը արդյունք ունի, արտաքին import identity չկա։ Նույն անունը ինքնության ապացույց չի տալիս։ | Օգտագործել provenance կամ արտաքին roster ID, ձեռքով առանձնացնել դասախոսի կարգով։ Բարձր։ | Ոչ՝ քանի դեռ միացում/cleanup չի արվում |
| BR-11 | P2 | Retention-ի խոստումը որոշ տվյալների համար չփաստագրված է։ Production-ում 3974 raw answer և հին integrity պահեստ։ | Ընդունել privacy notice, data retention և support ընթացակարգ։ Առանձին որոշել հին գրառումների քաղաքականությունը։ Միջին։ | Հանրային rollout-ի համար |
| BR-12 | P3 | CSV missing structured column-ը ցույց էր տալիս generic configuration error, իսկ ձևանմուշը միայն single օրինակ ուներ։ Լուծված է տեղական թեկնածուում։ [client/editor.tsx](../../client/editor.tsx#L1298) | Ութ տեսակի օրինակ, ճիշտ դաշտով հուշում և իրական CSV/JSON round trip։ Փոքր։ | Ոչ |
| BR-13 | P3 | Super Admin setup-ում երկար setup seed-ը հնարավոր էր պատճենել Authenticator code դաշտ, ինչից ստացվում էր regex-ի սխալ։ Լուծված է տեղական թեկնածուում՝ վեցանիշ ձևաչափ, հուշում և validation։ Login-ի recovery code-ը շարունակում է աշխատել։ [client/control-center.tsx](../../client/control-center.tsx#L303) | Հուշում և 6 թվի validation։ Փոքր։ | Ոչ |
| BR-14 | P3 | Հին բեռնվածության in-process script-ը սպասում էր 50 պահպանված արդյունք, այդ թվում 12 հյուրի։ 023-ի դեպքում ճիշտ թիվը 38 էր։ Լուծված է թեստային գործիքում՝ նաև raw answer=0 հաստատմամբ։ [scripts/load-enrollment.ts](../../scripts/load-enrollment.ts#L116) | Հարմարեցվել է 023 հնարավորությանը։ Փոքր։ | Ոչ |

## 12. Գործարկման հերթականությունը և վերադարձը

**Գնահատման չափանիշը.** «Անցել է» միայն կրկնվող մեկուսացված կամ թույլատրված production ապացույցով։ «Պայմանական»՝ կա գործունակ ապացույց, դեռ բաց է արտադրական ընդունման պահանջը։ «Սպասում է»՝ բլոկավորող ապացույցը բացակայում է։ Ընդհանուր միջին տոկոս չի օգտագործվում։

| Բաժին | Արդյունք | Բետայի հաջորդ պայման |
| --- | --- | --- |
| Authentication, Admin Control Center, անվտանգ դերեր | Անցել է հիմնականը | Դեր առ դեր կրկնել ընտրովի երկրորդական գործողությունները և ավելացնել production safe-operator checklist։ |
| Email verification | Պայմանական | Համաձայնեցված հասցեին իրական առաքում և մեկանգամյա ավարտ փորձնական launch-ից առաջ։ |
| Organizations, enrollment, independent users, Student Portal | Անցել է հիմնականը | Directory-ի գործնական mapping միայն հաստատված դասընթացներով և rollout-ի հաղորդակցում։ |
| Lecturer Workspace և Quiz Editor | Անցել է հիմնականը | Լրացնել archive/delete matrix և media-heavy workflow։ |
| Multiplayer, Guest joining, պաշտոնական միավոր | Անցել է տեղականում | Հսկվող փորձ parity staging-ում 50–100 և մեկ իրական Android/iOS զույգ։ |
| Security և DB architecture | Պայմանական | Runtime DB արտոնությունների նվազեցում, queue/abuse թիրախային ստուգում։ |
| Performance, scalability, infrastructure | Սպասում է | Render-equivalent staging չափում և աճի պայմաններ։ |
| Backup/recovery | Սպասում է | Թարմ 022 dump + restore, 023 rehearsal այդ պատճենի վրա։ |
| Accessibility և automated testing | Պայմանական | Բաց մատրից՝ real devices, VoiceOver, tablet, locale completeness և բացակայող coverage benchmark։ |

1. **Մինչև որևէ հանրային rollout** հաստատել օգտագործման քաղաքականությունը և թարմ restore, վերջապես մեկ անգամ թեստավորել համաձայնեցված իրական նամակով, սահմանել migration/runtime իրավունքները և հստակ արձանագրել 023-ի ուժի մեջ մտնելու օրը։
2. **Փոքր կառավարելի փորձ** մեկուսացված parity միջավայրում անցկացնել 50 և 100 խաղացողի սցենարները՝ ներառելով shared-IP, սառը մեկնարկ, միավորների reconciliation և 10+ րոպե telemetry։ Սահմանել պիլոտի ժամանակացույց և հսկող պատասխանատու։
3. **Բազայի օպտիմալացում** հավաքել p95/p99 HTTP, ACK, DB և queue չափումներ։ Պլանը և pool-ը շտկել տվյալներից հետո։ Առաջին նպատակը ծանր analytics-ը, media decode-ը և scrypt burst-ը խաղի critical lane-ից պաշտպանելն է։ Առանձին չափել ընտրված ինդեքսների և filter-ների ազդեցությունը։
4. **Մասշտաբավորում** եթե 0.1 CPU կամ 512 MB սահմանը խանգարում են թիրախներին, փորձարկել միշտ բաց staging ծառայություն՝ 0.5 CPU/512 MB և 1 CPU/2 GB համեմատությամբ։ Սրանք չափման թեկնածուներ են։ 250+ ֆինանսական կամ կարողության երաշխիք չեն։ DB runtime pool, բազմագործընթաց socket coordination և object storage հաջորդաբար գնահատել ըստ չափված խնդրի։

**Ստուգելու և թողարկելու հրամաններ՝ միայն սեփականատիրոջ հաջորդ հաստատումից հետո։** Նախ [կարգավորել private PostgreSQL services և կատարել restore rehearsal](../../DEPLOYMENT.md)։ Գործող դասերը փակելուց և backup verify-ից հետո։

```bash
git fetch origin main
release_sha=842334408a379733f450d3e522d17cea885a1384
git merge-base --is-ancestor origin/main "$release_sha"
git diff --stat origin/main "$release_sha"
npm run typecheck
npm run lint
npm run build
git push origin "$release_sha:refs/heads/main"
render deploys create srv-dc8jjqui0phs73ctcohg --commit "$release_sha" --wait --confirm
curl --fail --silent --show-error https://byterival.onrender.com/api/health
```

Render-ում ստուգել exact commit-ը, startup-ը, միգրացիա 023-ի ledger-ը read-only, Admin/Student/Lecturer protected route-երը և մեկ համաձայնեցված թողարկման smoke։ Backup-ը երբեք չվերականգնել արտադրական բազայի վրա։ App rollback-ի սկզբնական հենակետը `66ad541a17674c1aebdcfca1bafc084791003e04` է։ 023-ն ավելացնում է երկու սյունակ, բայց նոր խաղից արդեն վերացված անհատական ընտրանքները code rollback-ով չեն վերականգնվում։ DB վերականգնումը պահել առանձին և անվտանգ։ [Render rollback սահմաններ](https://render.com/docs/free)

**Փոփոխված ֆայլեր.** `client/armenian.ts`, `client/control-center.tsx`, `client/editor.tsx`, `public/examples/quiz-all-types.csv`, `scripts/load-beta-audit.ts`, `scripts/load-enrollment.ts`, `tests/classroom.spec.ts`, `PROGRESS.md` և երկու պահանջված audit փաստաթուղթ։ Աուդիտի կոդի commit-ից հետո հաշվետվությունները պահվում են առանձին docs checkpoint-ով։ Production deployment և schema migration չեն գործարկվել։

## Կցորդ․ Բազայի աղյուսակների գումարային չափերը

Տողերի քանակները միևնույն read-only snapshot-ից են։ Heap-ը PostgreSQL table size-ն է, որը ներառում է TOAST/FSM/VM անհրաժեշտության դեպքում։ Լրիվ չափը ներառում է ինդեքսները։

| Աղյուսակ | Տողեր | Heap KiB | Index KiB | Ընդհանուր KiB |
| --- | ---: | ---: | ---: | ---: |
| `answers` | 3,974 | 672 | 704 | 1376 |
| `participants` | 352 | 120 | 304 | 424 |
| `quizzes` | 14 | 256 | 32 | 288 |
| `results` | 351 | 88 | 120 | 208 |
| `students` | 204 | 96 | 112 | 208 |
| `fair_play_events` | 141 | 56 | 128 | 184 |
| `memberships` | 202 | 64 | 80 | 144 |
| `quiz_versions` | 11 | 112 | 32 | 144 |
| `session_achievements` | 70 | 120 | 16 | 136 |
| `games` | 37 | 56 | 64 | 120 |
| `rounds` | 323 | 72 | 48 | 120 |
| `uploads` | 1 | 80 | 32 | 112 |
| `integrity_events` | 130 | 56 | 56 | 112 |
| `control_events` | 76 | 48 | 48 | 96 |
| `audit_logs` | 61 | 56 | 32 | 88 |
| `auth_sessions` | 2 | 16 | 48 | 64 |
| `assignments` | 41 | 16 | 48 | 64 |
| `student_sessions` | 0 | 16 | 48 | 64 |
| `student_registration_links` | 0 | 16 | 48 | 64 |
| `practice_rooms` | 0 | 8 | 48 | 56 |
| `leaderboard_shares` | 1 | 16 | 32 | 48 |
| `lecturers` | 3 | 16 | 32 | 48 |
| `practice_permissions` | 2 | 16 | 32 | 48 |
| `control_owner` | 1 | 16 | 32 | 48 |
| `control_setup` | 0 | 16 | 32 | 48 |
| `student_activations` | 1 | 16 | 32 | 48 |
| `groups` | 16 | 16 | 32 | 48 |
| `control_sessions` | 1 | 16 | 32 | 48 |
| `course_organizations` | 1 | 16 | 32 | 48 |
| `organization_lecturers` | 1 | 16 | 32 | 48 |
| `student_accounts` | 1 | 16 | 32 | 48 |
| `courses` | 13 | 16 | 32 | 48 |
| `student_enrollment_requests` | 0 | 8 | 32 | 40 |
| `organizations` | 1 | 16 | 16 | 32 |
| `student_account_links` | 0 | 8 | 24 | 32 |
| `public_practice_permissions` | 2 | 16 | 16 | 32 |
| `guest_quiz_permissions` | 2 | 16 | 16 | 32 |
| `student_pending_registrations` | 0 | 8 | 24 | 32 |
| `quiz_publications` | 2 | 16 | 16 | 32 |
| `account_tokens` | 0 | 8 | 24 | 32 |
| `answer_drafts` | 0 | 16 | 16 | 32 |
| `migrations` | 22 | 16 | 16 | 32 |
| `control_recovery_codes` | 10 | 16 | 16 | 32 |
| `control_organization_settings` | 1 | 16 | 16 | 32 |
| `student_live_rooms` | 0 | 8 | 16 | 24 |
| `student_live_players` | 0 | 8 | 16 | 24 |
| `practice_players` | 0 | 8 | 16 | 24 |
| `question_bank` | 0 | 8 | 16 | 24 |
| `control_announcements` | 0 | 8 | 16 | 24 |
| `lecturer_applications` | 0 | 8 | 16 | 24 |
| `practice_results` | 0 | 8 | 16 | 24 |
| `official_rematches` | 0 | 8 | 16 | 24 |
| `platform_account_events` | 0 | 8 | 16 | 24 |
| `student_import_identities` | 0 | 8 | 16 | 24 |
| `control_settings` | 0 | 8 | 8 | 16 |
| `platform_admins` | 0 | 8 | 8 | 16 |
| `integrity_reviews` | 0 | 8 | 8 | 16 |
| `group_discovery` | 0 | 8 | 8 | 16 |
| `practice_answers` | 0 | 8 | 8 | 16 |
| `student_live_permissions` | 0 | 8 | 8 | 16 |
| `account_blocks` | 0 | 8 | 8 | 16 |
| `control_mfa_recovery` | 0 | 8 | 8 | 16 |
| `participant_account_sessions` | 0 | 8 | 8 | 16 |
| `practice_answer_drafts` | 0 | 8 | 8 | 16 |
