# ربط Clinova وLabnova

هذه ميزة مستقلة عن تسجيل الطلبات اليدوية في المعمل. من تبويب **التحاليل والأشعة** في ملف المريض، يختار المستخدم المصرّح له معملًا مرتبطًا وتحاليل من دليل هذا المعمل. يظهر الطلب في تبويب **Clinova** في Labnova. موظف الاستقبال أو مدير المعمل يستلمه، ومدير المعمل فقط يعتمد النتيجة المكتوبة ويرسلها. تظهر النتيجة في Clinova بعد الضغط على **تحديث النتائج**. الاعتماد في هذه النسخة نصّي ونهائي؛ لا تُرسل نتائج تلقائيًا أو ملفات PDF أو رسائل واتساب.

## تشغيل بيئة اختبار

1. استخدم مشروعَي Firebase منفصلين للاختبار وحسابات ومرضى تجريبيين فقط. لا تستخدم بيانات مرضى حقيقية قبل مراجعة سياسات مشاركة البيانات والصلاحيات واختبار التشغيل الفعلي. انشر قواعد RTDB المرفقة في **مشروع Labnova التجريبي فقط**: مسار `clinovaBridge` غير متاح لتطبيقات العميل مباشرة، والقواعد تضيف فهارس الاستعلامات.
2. شغّل خدمة الربط من تطبيق API في Labnova على استضافة خادم منفصلة تدعم Node وHTTPS وApplication Default Credentials (ADC). استخدم هوية خدمة مخصصة: قراءة Firebase Authentication للتحقق من إلغاء التوكن في المشروعين، قراءة Clinova RTDB وقراءة/كتابة Labnova RTDB. اضبط وصول قاعدة البيانات بأقل صلاحيات ممكنة في بيئة الاستضافة. لا تضع اعتماد الخادم في `VITE_*` أو Git أو ملفات الواجهة. لا تستضف نقاط API الخاصة بـ PostgreSQL المحلية على عنوان الخدمة العام.
3. اضبط المتغيرات أدناه. استخدم عناوين المشروعين الفعلية في بيئة الاختبار، وOrigins كاملة بلا مسار وبلا شرطة أخيرة. عند العمل خلف خادم HTTPS مرّر الطلبات إلى المنفذ الداخلي، ولا تسجّل ترويسة Authorization أو محتوى طلبات الربط.

```dotenv
CLINOVA_BRIDGE_ENABLED=true
BRIDGE_CLINOVA_PROJECT_ID=demo-clinova
BRIDGE_CLINOVA_DATABASE_URL=https://demo-clinova-default-rtdb.firebaseio.com
BRIDGE_LABNOVA_PROJECT_ID=demo-labnova
BRIDGE_LABNOVA_DATABASE_URL=https://demo-labnova-default-rtdb.firebaseio.com
BRIDGE_ALLOWED_ORIGINS=https://clinic-staging.example.com,https://lab-staging.example.com
BRIDGE_HOST=127.0.0.1
PORT=3002
```

```sh
npm ci
npm run build -w @labnova/api
npm run start:bridge -w @labnova/api
```

4. من لوحة إدارة Firebase في **بيئة الاختبار** فقط، أضف ربط معمل ومستخدم عيادة واحدًا كبداية. استخدم Clinic ID وLab ID وFirebase Auth UID الموجودة في المشروعين، ولا تُضف القيم التجريبية حرفيًا:
   - Labnova RTDB: `clinovaBridge/links/CLINIC_ID/LAB_ID` = `{"active":true,"clinicName":"عيادة تجريبية","labName":"معمل تجريبي"}`.
   - Labnova RTDB: `clinovaBridge/clinicUsers/CLINIC_ID/CLINOVA_AUTH_UID` = `{"active":true}`.
   - Clinova RTDB: يجب أن يكون `users/CLINOVA_AUTH_UID` نشطًا (`status: "active"`) ومربوطًا بنفس `clinicId`.
   - أضف أعضاء Labnova ودليل التحاليل بالطريقة المعتادة. استخدم حساب معمل لديه دور `admin` أو `reception` في `labMembers/LAB_ID/LABNOVA_AUTH_UID`. المدير وحده يعتمد النتيجة.
5. اضبط `VITE_LABNOVA_BRIDGE_URL` في Clinova و`VITE_CLINOVA_BRIDGE_URL` في Labnova إلى عنوان خدمة HTTPS (من غير `/bridge/v1`)، واضبط `VITE_LABNOVA_LAB_ID` في Labnova للمعمل المقصود، ثم أعد بناء الواجهتين. عدم تعيين عنوان الخدمة يترك بقية الواجهات كما هي.
6. اختبر الطلب بحسابي عيادة ومعمل تجريبيين، ثم بحساب معمل آخر للتأكد من الرفض. لوقف وصول عيادة إلى معمل عطّل سجل الربط؛ المختبر يظل قادرًا على مراجعة الطلبات القائمة والعيادة لا يمكنها عرضها أثناء التعطيل. لتعطيل الربط ككل، أوقف الخدمة أو غيّر `CLINOVA_BRIDGE_ENABLED` وأعد تشغيلها. التخزين القائم لا يُحذف بالإيقاف.

يعرف المعمل اسم المريض والتحاليل المطلوبة فقط من بيانات الملف. لا تُنقل أرقام التليفون، العناوين أو كشف المريض. النتيجة لا تظهر في Clinova قبل النشر، وسجل الطلب يحتفظ بوقت ومُنفّذ الإرسال والاستلام والنشر. طلبات Clinova تظهر في صندوق الربط ولا تُضاف تلقائيًا إلى قائمة طلبات LIS اليدوية. يعرض كل صندوق أحدث ٥٠ طلبًا.

`npm run test:bridge -w @labnova/api` يتحقق عبر HTTP من دورة الطلب ومنع الاطلاع بين العيادات والمعامل وتكرار الطلب. الاختبار يستبدل Firebase بمخزن وهوية تجريبيين؛ لا يغني عن اختبار الاعتمادات وقواعد Firebase في بيئة الاختبار قبل الإنتاج.
