# ByteRival-ի Gmail API նամակների թողարկում

## Google Cloud և ուղարկողը

ByteRival-ի առանձին Gmail հաշիվն է OAuth-ի միակ լիազորողը։ Ուսանողները և դասախոսները կարող են ստանալ նամակներ սովորական վավեր էլ․ հասցեներով։ Նրանց Google հաշիվը չի մասնակցում ByteRival-ի նույնականացմանը։

Dedicated նախագծի համար **Personal mode**-ը հարմար է, քանի որ OAuth-ը նախատեսված է միայն նախագիծը ստեղծած ուղարկողի հաշվի համար։ Google-ի փաստաթղթով այս ռեժիմում չկա External Testing-ի յոթօրյա ժամկետ կամ OAuth հաստատման գործընթաց։ Եթե հետագայում մի քանի Google հաշիվ պետք է լիազորեն ուղարկումը, պետք է այլ OAuth նախագիծ ընտրել։ Gmail ուղարկման իրավունքը Google-ը դասակարգում է որպես զգայուն։ External նախագծում պահեք **In production** ռեժիմը և անցեք պահանջվող հաստատումը։ [Google Auth Platform-ի ռեժիմները](https://support.google.com/cloud/answer/15544987) · [Gmail-ի իրավասությունները](https://developers.google.com/workspace/gmail/api/auth/scopes)

Նոր կարգավորման կամ վերալիազորման քայլերը.

1. Նույն ուղարկողի հաշվով բացեք [Personal mode-ի կարգավորումը](https://console.cloud.google.com/auth/overview/personal)։ Ստեղծեք կամ ընտրեք առանձին նախագիծ, ցուցադրվող անվան համար ընտրեք **ByteRival**, իսկ հաճախորդի տեսակը թող լինի **Desktop app**։
2. Միացրեք [Gmail API-ն](https://console.cloud.google.com/apis/library/gmail.googleapis.com) հենց այդ նախագծում։ Ներբեռնեք OAuth հաճախորդի JSON-ը պահոցից դուրս և սահմանափակեք դրա հասանելիությունը՝ `chmod 600`։
3. Միացրեք միայն `https://www.googleapis.com/auth/gmail.send` թույլտվությունը։ Տեղային հրամանը բացում է Google-ի համաձայնությունը համակարգային դիտարկիչում և ստանում refresh token-ը PKCE-ով պաշտպանված loopback հասցեով։ Google-ում ընտրեք նույն ուղարկողի հաշիվը։ [Google-ի Desktop OAuth ընթացակարգը](https://developers.google.com/identity/protocols/oauth2/native-app)

```sh
node scripts/authorize-gmail.mjs "$HOME/Downloads/<client-file>.json" \
  '<dedicated-sender>@gmail.com' "$HOME/.config/byterival/gmail.env" personal
```

Հրամանը գրում է mode `0600` սահմանափակ հասանելիությամբ նոր ֆայլ։ Վերալիազորման դեպքում օգտագործեք նոր ֆայլի անուն, ապա անվտանգ փոխարինեք Render-ի համապատասխան արժեքը։ Refresh token-ը կարող է չեղարկվել նաև Personal mode-ում, օրինակ՝ ուղարկողի Google գաղտնաբառի փոփոխության կամ թույլտվության հետկանչի դեպքում։ [Google-ի refresh token-ի ժամկետները](https://developers.google.com/identity/protocols/oauth2#expiration)

## Render

Օգտագործեք գործող **byterival** ծառայությունը և նույն Neon կապը։ **Environment** բաժնում անհրաժեշտ են `EMAIL_PROVIDER=gmail_api`, `GMAIL_USER`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` և `GOOGLE_REFRESH_TOKEN`։ `EMAIL_FROM` պարտադիր չէ և սահմանելու դեպքում պետք է համընկնի Gmail ուղարկողի հասցեին։ `PUBLIC_ORIGIN`-ը վերցվում է Render-ի HTTPS հասցեից։

Առաջին թողարկմանը `BYTERIVAL_INDEPENDENT_REGISTRATION` և `BYTERIVAL_LECTURER_APPLICATIONS` թողեք չսահմանված կամ `0`։ Գործող հաշիվների մուտքն ու հյուրերի մուտքը շարունակում են գործել։ Գաղտնի արժեքները պահեք միայն Render-ի Environment-ի գաղտնի կարգավորումներում կամ տեղային փակ ֆայլում։ Render-ի **Save only** ընտրությունը փոփոխությունները կիրառում է հաջորդ թողարկման ժամանակ։ [Render-ի միջավայրի կարգավորումները](https://render.com/docs/configure-environment-variables)

### Տեղադրել ստուգված commit-ը

1. Ստուգեք build-ը, Neon-ի պահուստի վերականգնումը և ակտիվ դասերի բացակայությունը՝ [թողարկման ընթացակարգով](PRODUCTION_RELEASE.md)։ Gmail թարմացումը նոր migration չի ավելացնում։
2. `<verified-commit>`-ի փոխարեն դրեք ստուգված ամբողջական SHA-ն և հրապարակեք հենց այն։

   ```sh
   release='<verified-commit>'
   git push origin "${release}:refs/heads/main"
   render deploys create srv-dc8jjqui0phs73ctcohg --commit "$release" --wait --confirm
   ```

3. `/api/health`-ը պետք է վերադարձնի HTTP 200։ Render-ի runtime գրառումներում `gmail_oauth_ready`-ը հաստատում է, որ գործող սերվերը HTTPS-ով ստացել է Google access token։ `/api/account/capabilities`-ում `email: true`-ը նշանակում է, որ տեղակայման արժեքները կարգավորված են։ Թողարկման այս փուլում `independent` և `lecturerApplications` արժեքները պետք է լինեն `false`։
4. Render-ից իրական առաքումը առանձին ստուգեք ձեր թույլատրած գործող փորձնական հաշվի **Forgot password** հոսքով և ստացողի Inbox-ով։ Նոր հանրային գրանցումն ակտիվացրեք միայն այս ստուգումից հետո՝ յուրաքանչյուր դերի դրոշն առանձին միացնելով։ Տեղային փորձնական նամակի ստացումը հաստատում է ուղարկողի իրավունքն ու Gmail առաքումը։

## Ստուգված թողարկումը

- Google-ի OAuth համաձայնությունը ստացվել է առանձին Gmail ուղարկողի հաշվով։ Refresh token-ը ձեռք է բերվել միայն `gmail.send` scope-ով, պահվել է տեղային փակ ֆայլում և ուղարկվել է Render-ի գաղտնի միջավայրի կարգավորումներին։ Gmail API-ի նախնական փորձը մերժվել էր անջատված API-ի պատճառով։ API-ն միացնելուց հետո Google-ը ընդունել է մեկ փորձնական նամակ, իսկ թույլատրված ստացողը հաստատել է ստացումը։
- GitHub-ի և Render-ի հրապարակված commit-ն է `02d41d011966ce67d46344767dedd0c2df839652`։ Render deployment-ը `dep-dcb8io8jo6nc73dq4860` է։ Runtime-ի `gmail_oauth_ready` գրառումը հաստատել է Google-ի հետ HTTPS կապով access token-ի ստացումը։ Առողջության ստուգումը պատասխանել է HTTP 200։ Երկու գրանցումները փակ են, Guest Workspace-ը և PIN-ի էջը աշխատել են։ [ByteRival](https://byterival.onrender.com/)
- TypeScript-ը, ESLint-ը, build-ը, SQLite-ի և PostgreSQL-ի 58-ական ավտոմատ թեստերն ու Chrome-ի 10-ական սցենարներն անցել են։ Հրավերը, հաստատումը, երկու դերերի գաղտնաբառի վերականգնումը, նախկին մուտքի չեղարկումը և սեսիայի վերականգնումը ստուգվել են հորինված հաշիվներով։
- Neon-ի պահուստից մեկուսացված բազայում վերականգնվել են բոլոր 46 աղյուսակները։ Թողարկումից հետո նախորդ 45 աղյուսակների բովանդակությունը նույնական է եղել պահուստին՝ միգրացիայի մատյանի առանձին ստուգմամբ։ Նոր միգրացիա չի ավելացվել։
- Իրական inbox ստուգումն արվել է տեղային Gmail ադապտերից։ Render-ից ստուգվել է OAuth կապը։ Render-ից հասցեատիրոջ Inbox առաքումն առանձին ստուգման կարիք ունի։ Թույլատրված հասցեն գործող ByteRival հաշիվ չունի, հետևաբար այդ հասցեով production **Forgot password** փորձարկումը չի ուղարկի նամակ։

## Հոսքեր և առաքման սահմաններ

- Ուսանողի ինքնուրույն գրանցման կոդը կապված է HttpOnly cookie-ին։ Կոդը լռելյայն ուժի մեջ է 15 րոպե, հինգ փորձի սահմանով։ Ուսանողը կարող է խնդրել նոր կոդ, իսկ դասախոսը՝ վերահաստատման հղում իր անավարտ հայտի համար։ Նոր հարցումների միջև կա առնվազն մեկ րոպե ընդմիջում։
- Ընդունված հրավերով ուսանողը հաստատում է հրավերում ամրագրված հասցեն ու ակտիվացնում ցուցակի նույն գրառումը։ Առկա հաշիվը կապվում է հաստատված ուսանողական ID-ին։ Դասախոսի հաստատումը և գաղտնաբառի փոփոխությունը նամակ են ստեղծում նաև այն դեպքում, երբ բուն գործողությունն արդեն պահպանված է։
- Հղումների հում token-ները բազայում չեն պահվում։ PostgreSQL և SQLite ներդրված գործարքները պաշտպանում են մեկանգամյա կիրառումը։ Հաստատման հղման լռելյայն ժամկետը 24 ժամ է, վերականգնման հղմանը՝ 30 րոպե։ Կարգավորիչներն են `STUDENT_REGISTRATION_CODE_MINUTES`, `EMAIL_VERIFICATION_TOKEN_MINUTES` և `PASSWORD_RESET_TOKEN_MINUTES`։
- Gmail-ը սահմանափակում է ուղարկման ծավալը։ ByteRival-ը սահմանափակում է զուգահեռ ուղարկումները և հաշվի է առնում `Retry-After`-ը։ Երբ Gmail-ը կարող էր արդեն ընդունել նամակը, համակարգը ավտոմատ չի կրկնում՝ հնարավոր կրկնօրինակից խուսափելու համար։ Եթե նամակը չեք տեսնում, ստուգեք Spam-ը, ապա մեկ րոպե անց նորից խնդրեք։ Gmail-ի ընդունման հաստատումը և inbox առաքումը տարբեր ստուգումներ են։ [Gmail-ի սխալների և սահմանաչափերի ուղեցույցը](https://developers.google.com/workspace/gmail/api/guides/handle-errors)
- Գործընթացի վերագործարկման ժամանակ հիշողության մեջ մնացած նամակը կարող է պահանջել ձեռքով վերահղում։ Առկա հաշվի սովորական մուտքը email ծառայությունից կախված չէ։ `oauth_revoked` գրառման դեպքում վերալիազորեք նույն Gmail հաշիվը և փոխարինեք refresh token-ը։
