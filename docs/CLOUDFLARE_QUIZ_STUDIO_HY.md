# ByteRival և Cloudflare Workers AI

Cloudflare-ի երթուղին օգտագործում է աշխատող հաշվի Workers Free փաթեթը և առանձին, այդ հաշվով սահմանափակված Workers AI token։ ByteRival-ը Cloudflare է ուղարկում միայն ընտրացանկի հանրային թեման ու վիկտորինայի կարգավորումները։ Հաշվի տվյալները, ազատ տեքստը, նյութերը և վերբեռնումները չեն մտնում այս երթուղի։ [Cloudflare-ի տվյալների քաղաքականություն](https://developers.cloudflare.com/workers-ai/platform/data-usage/)

Cloudflare-ը Workers Free-ի համար նշում է օրական 10,000 Neuron սահմանաչափ։ ByteRival-ը նաև սահմանափակում է դիմումները օրական 30 փորձով և պատասխանը՝ 3,000 token-ով։ Համատեղ օգտագործվող հաշվի մյուս ծառայությունների ծախսը չի չափվում ByteRival-ի ներսում։ Գործարկման համար հաստատիր հենց Workers Free պլանը և օգտագործիր Cloudflare-ի անվճար սահմանաչափի ներսում հասանելի մոդելները։ Երեքից ավելի հարցերի համար ByteRival-ն օգտագործում է Llama 3.3 70B Fast-ը՝ 35 վայրկյան սահմանով անգլերեն հարցերի և 58 վայրկյան սահմանով հայերեն հարցերի համար։ Փոքր հարցաշարերն օգտագործում են Gemma 4-ը։ Բացատրություններով հանրային սևագիրն օգտագործում է մեկ լրացուցիչ սահմանափակ հարցում՝ ստուգելու պատասխանի ու բացատրության համապատասխանությունը։ Չհաստատված բացատրությունները թաքցվում են։ [Cloudflare-ի գները](https://developers.cloudflare.com/workers-ai/platform/pricing/)

## Գործարկում

1. Cloudflare-ի հաշվով մուտք գործել ու ստուգել Workers Free պլանը։ Workers AI-ի համար ստեղծել միայն այդ հաշվին սահմանափակված token։ Գաղտնի արժեքը պահել Render-ում։ [Cloudflare-ի REST API ուղեցույցը](https://developers.cloudflare.com/workers-ai/get-started/rest-api/)
2. Նույն token-ով ուղարկել միայն ուսումնական փորձնական հանրային հարցում։ Հաստատել մոդելի իրական, վավեր JSON պատասխանը։
3. Render-ի ByteRival ծառայության Environment բաժնում ավելացնել `BYTERIVAL_CLOUDFLARE_ACCOUNT_ID`, `BYTERIVAL_CLOUDFLARE_TOKEN`, `BYTERIVAL_CLOUDFLARE_FREE_APPROVED=1` և `BYTERIVAL_AI_PROVIDER=multi` արժեքները՝ ընտրելով **Save only** մինչև միգրացիայի ստուգումն ու վերահսկվող թողարկումը։ [Render-ի գաղտնի կարգավորումներ](https://render.com/docs/configure-environment-variables)
4. Կիրառել և ստուգել 035 միգրացիան, որը PostgreSQL-ում ընդլայնում է գործող սահմանափակումը նույն աղյուսակի վրա և պահպանում արդեն տրված իրավունքները։ [Production-ի թողարկման ընթացակարգ](PRODUCTION_RELEASE.md)
5. Գործարկել ստուգված commit-ը։ Super Admin-ում միացնել միայն Quiz AI մոդուլը և Quiz AI երթուղիների ցանկում ընտրել Cloudflare Workers AI-ը, եթե այն անջատված էր։ Հաստատված փորձնական հաշիվով բացել AI Quiz Studio-ն, ընտրել հանրային թեմա, ստեղծել օրինական հարցեր և ստուգել նախադիտումը։

## Հետադարձ

Quiz AI մոդուլը կարելի է փակել Super Admin-ից։ Եթե թողարկումը խափանում է գործող կայքը, Render-ում վերադարձնել վերջին ստուգված `45628cab858e990768c4903c79ab592ac9efc77e` commit-ը։ Ընդլայնված SQL սահմանափակումը թույլ է տալիս պահպանել նաև նախորդ մատակարարների գրառումները։
