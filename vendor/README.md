# المكتبات الخارجية (نسخ محلية)

كانت تُحمَّل من `cdn.jsdelivr.net`؛ نُسخت هنا حرفياً (بلا تعديل) من حزم npm بنفس الإصدار، ثم أُزيل jsdelivr من `script-src` في كل الصفحات.
كل ملف مربوط في الصفحات بقيمة `integrity` (SHA-384) المذكورة أدناه، وهناك اختبار (`tests/csp.test.mjs`) يتأكد أن الملفات تطابق القيم.

| الملف | الحزمة | الإصدار | الرخصة | الحجم | SHA-384 |
|---|---|---|---|---|---|
| `chart.umd.js` | chart.js | 4.4.1 | MIT | 200 KB | `sha384-dug+JxfBvklEQdJ4AYuBBAIScUz0bVN73xpy273gcAwHjb3qI0fXmuYNaNfdyYJG` |
| `jspdf.umd.min.js` | jspdf | 2.5.1 | MIT | 355 KB | `sha384-JcnsjUPPylna1s1fvi1u12X5qjY5OL56iySh75FdtrwhO/SWXgMjoVqcKyIIWOLk` |
| `jspdf.plugin.autotable.min.js` | jspdf-autotable | 3.8.2 | MIT | 38 KB | `sha384-fCAW/rDWORTbQXSiB7mOg0QtQ5c+r0f544y6XoKjuVva0nMBlCpNUjiFeG5iMdS3` |
| `JsBarcode.all.min.js` | jsbarcode | 3.11.6 | MIT | 59 KB | `sha384-Kk5SjBOKprEnGfyBWfD2zROFd1Cu8kwOXxG2GIhYPcoDL2rBJS9P8Ud1ZMy4412a` |
| `qrcode.min.js` | qrcodejs | 1.0.0 | MIT (حسب ملف LICENSE في الحزمة) | 19 KB | `sha384-3zSEDfvllQohrq0PHL1fOXJuC/jSOO34H46t6UQfobFOmxE5BpjjaIJY5F2/bMnU` |
| `bidi.min.js` | bidi-js | 1.0.3 | MIT | 11 KB | `sha384-wQtTdqzwTFhzi4xIX4wrLGvJHshKoK61RCcjZ4lwr/sZBggODJHSpl5bHBcUfeV2` |
| `xlsx.full.min.js` | xlsx | 0.18.5 | Apache-2.0 | 861 KB | `sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw` |
| `html2pdf.bundle.min.js` | html2pdf.js | 0.10.1 | MIT | 884 KB | `sha384-Yv5O+t3uE3hunW8uyrbpPW3iw6/5/Y7HitWJBLgqfMoA36NogMmy+8wWZMpn3HWc` |

## التحديث
1. `npm view <الحزمة> version` ثم نزّلي الإصدار الجديد (`npm pack <الحزمة>@<الإصدار>`) وانسخي الملف نفسه فوق القديم.
2. احسبي SHA-384: `openssl dgst -sha384 -binary <الملف> | openssl base64 -A` وضعيها بعد `sha384-` في كل صفحة تستخدمه.
3. شغّلي `node --test tests/*.test.mjs` وارفعي رقم `VERSION` في `sw.js`.

ملاحظة: `chart.umd.js` هو نفس Chart.js 4.4.1 المصغّر من الحزمة (jsDelivr كان يولّد نسخة `.min.js` بنفسه ولا توجد في npm).
