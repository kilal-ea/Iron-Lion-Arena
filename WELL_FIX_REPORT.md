# تقرير إصلاح البئر المركزي (`WELL_FIX_REPORT`)

> **تاريخ التنفيذ:** 2026-12-31  
> **المسار:** `C:\Users\KILAL\Desktop\Iron-Lion-Arena`  
> **المرجع:** [PROJECT_FULL_AUDIT.md](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/PROJECT_FULL_AUDIT.md)  
> **النطاق:** إصلاح هندسي مباشر لفتحة البئر المركزي وقاعها وغطاء الدلو وحلقة الظل الأرضي فقط. لم تُعدّل الإضاءة أو الخامات أو الجدران أو الأبراج أو البوابة أو النباتات أو الفراشات أو `dimensions.ts` أو `buildArena.ts`.

---

## 1. وصف المشكلة الأصلية وأسبابها الهندسية الحقيقية

بعد فحص كل المجسمات المحيطة بالبئر `(0, 0, 0)` ضمن نطاق `r ≤ 4.35` م وارتفاع `y ∈ [-4.4, +4.05]` م واختبارها بأشعة (Raycasting) واتجاهات Normals عبر Babylon `NullEngine`، تبيّن أن المشكلة لم تكن سبباً واحداً فقط، بل **أربعة أسباب هندسية مؤكدة مجتمعة**:

1. **انسداد كامل لفتحة البئر بسبب `castle_foundation_bed` ([OuterLandscape.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/OuterLandscape.ts)):**
   - كان صندوقاً مصمتاً واحداً بأبعاد `50.2 × 0.4 × 50.2` م وموضعه `y = -0.42` م.
   - سطحه العلوي عند **`y = -0.22` م** كان يعترض بئر الماء بالكامل فوق سطح الماء (`y = -2.20` م) وفوق قاع البئر (`y = -4.40` م).
2. **تداخل خلايا الأرضية `arena_floor_mesh` داخل جدار البئر ([ArenaFloor.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/ArenaFloor.ts)):**
   - كان شرط الحذف يفحص مركز الخلية فقط (`centerR < innerRadius * 0.94 ≈ 0.996` م)، مما ترك **`16` خلية أرضية** تمتد رؤوسها الداخلية إلى نصف قطر **`r = 0.8696` م** (أي ~**19 سم داخل جدار البئر الحجري** `innerRadius = 1.06` م) وتنحدر نحو `y = -0.26` م.
3. **غشاء ظل داكن يغطي فوهة البئر `well_contact_ao` ([ArenaFloor.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/ArenaFloor.ts)):**
   - كان لوحاً مربعاً مصمتاً `4.8 × 4.8` م عند ارتفاع `y = 0.032` م فوق الساحة (`0.029` م)، ويستخدم خامة `materials.contactAo` ذات التدرج الدائري الذي يصل إلى **أقصى عتامة (`alpha = 0.42`) في المركز `(0, 0)`** مباشرةً فوق فتحة البئر!
4. **إغلاق دلو البئر من الأعلى `well_bbody` ([CentralWell.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/CentralWell.ts)):**
   - كان يُنشأ بـ `MeshBuilder.CreateCylinder` بالإعداد الافتراضي (مغلق القمة والقاع، `y ∈ [-0.195, +0.195]`)، مما يخفي سطح الماء `well_bwater` الموضوع داخله عند `y = +0.13` م كلياً.

*ملاحظة تحقق إضافية:* تأكدنا عبر `NullEngine` أن `well_water_surface` و`well_pit_bottom` و`well_bwater` (`CreateDisc` مع `rotation.x = +Math.PI / 2`) لها Normal صحيح للأعلى `(0, +1, 0)`، وأن `well_inner_shaft` (`CreateTube` مع `Mesh.BACKSIDE`) له Normal صحيح للداخل (`dotRadial = -1.08`). كما أن `buildArena.ts` (ترتيب البناء) و`dimensions.ts` ليسا سبباً للمشكلة ولم يحتاجا تعديلاً.

---

## 2. الملفات التي تم فحصها

- [src/architecture/CentralWell.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/CentralWell.ts)
- [src/arena/ArenaFloor.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/ArenaFloor.ts)
- [src/arena/OuterLandscape.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/OuterLandscape.ts)
- [src/arena/buildArena.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/buildArena.ts)
- [src/arena/dimensions.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/dimensions.ts)
- [src/camera/CameraController.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/camera/CameraController.ts) (لمراجعة زاوية الرؤية إلى البئر)
- [PROJECT_FULL_AUDIT.md](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/PROJECT_FULL_AUDIT.md)

---

## 3. الملفات التي تم تعديلها

1. [src/arena/OuterLandscape.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/OuterLandscape.ts)
2. [src/arena/ArenaFloor.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/ArenaFloor.ts)
3. [src/architecture/CentralWell.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/CentralWell.ts)

---

## 4. شرح دقيق للتغييرات الهندسية

### أ) `src/arena/OuterLandscape.ts` — فتح ممر فعلي عبر قاعدة الأساس
- استُبدل الصندوق المصمت الواحد `castle_foundation_bed` بأربعة ألواح صلبة **غير متداخلة** (`foundation_north/south/east/west`) تحيط بفتحة مربعة مفتوحة بالكامل حول البئر بنصف عرض `holeHalf = ARENA_DIM.well.innerRadius + 0.06 = 1.12` م (خارج جدار الأنبوب الداخلي `1.08` م، ومغطاة بالكامل من الأعلى بطوق القاعدة الحجرية `rOut = 1.66` م والأحجار `rOut = 1.52` م).
- دُمجت الألواح الأربعة في Mesh واحد بنفس الاسم `castle_foundation_bed` ونفس الخامة `materials.meadowGround` ونفس السُمك (`0.4` م) والارتفاع (`y = -0.42` م) مع `freezeWorldMatrix()` للحفاظ على نداء رسم واحد (**1 Draw Call**).

### ب) `src/arena/ArenaFloor.ts` — تنظيف حدود الأرضية وتحويل `well_contact_ao` إلى حلقة مجوفة
1. **ثقب الأرضية `arena_floor_mesh`:**
   - تم تغيير شرط حذف المثلثات من `centerR < wellHoleR (0.996)` إلى فحص **أقرب زاوية للخلية** (`minCornerR < ARENA_DIM.well.innerRadius (1.06)`).
   - تمت إزالة الخفض الاصطناعي `y = Math.min(y, -0.26)` لأن جميع المثلثات المتبقية خارج `r = 1.06` م وتستقر أفقياً عند `y = 0` أسفل طوق القاعدة الحجرية.
   - النتيجة الهندسية: أقرب رأس مستخدم في `arena_floor_mesh` أصبح عند **`r = 1.2298` م** (0 مثلث داخل البئر)، وأبعد زاوية خلية محذوفة عند `1.5676` م (مغطاة بالكامل من الأعلى بـ `well_base_collar_proto` ذي `rOut = 1.66` م و`well_circular_plaza` ذي `rIn = 1.40` م).
2. **حلقة الظل الأرضي `well_contact_ao`:**
   - استُبدل اللوح المربع `CreateGround(4.8 × 4.8)` بحلقة دائرية مجوفة مكونة من `48` قطاعاً من `aoIn = ARENA_DIM.well.outerRadius (1.52 م)` إلى `aoOut = 2.45 م` عند ارتفاع `y = 0.031 م` مع `freezeWorldMatrix()`.
   - أُعيد استخدام نفس الخامة `materials.contactAo` دون إنشاء أي نسيج جديد عبر مطابقة إحداثيات UV الدائرية بحيث تقع الحافة الداخلية على `d = 0.25` (ذروة التظليل `0.42`) والخارجية على `d = 1.0` (`alpha = 0`).

### ج) `src/architecture/CentralWell.ts` — تفريغ دلو البئر الخشبي وضبط نصف قطر الماء داخله
- استُبدلت الأسطوانة المصمتة `well_bbody` (`CreateCylinder`) بجسم مجوف سميك الجدران باستخدام `MeshBuilder.CreateLathe` (`tessellation: 14`, `sideOrientation: Mesh.FRONTSIDE`) بنفس الأبعاد الخارجية تماماً (`rBot = 0.155`, `rTop = 0.200`, `y ∈ [-0.195, +0.195]`) مع سماكة جدار `0.02` م وقاع مغلق (`y ∈ [-0.195, -0.165]`) وفوهة علوية مفتوحة بالكامل.
- ضُبط نصف قطر قرص الماء `well_bwater` من `0.180` م إلى **`0.171` م** ليتطابق مع الجدار الداخلي للدلو عند ارتفاع `y = 0.13` م (نصف القطر الداخلي عند هذا الارتفاع = `0.1725` م) بدون اختراق الحواف الخشبية.

---

## 5. الأبعاد والمواقع التي تغيّرت

- **`ARENA_DIM` (موقع البئر، أبعاده، ارتفاع الطوق، عمق البئر `-4.4` م، منسوب الماء `-2.2` م، أبعاد السقف والدلو الخارجية):** **لم تتغير.**
- التعديلات الدقيقة الوحيدة في الأبعاد الفرعية:
  - فتحة `castle_foundation_bed`: تمت إضافة فتحة مربعة `2.24 × 2.24` م (`[-1.12, +1.12]`).
  - حدود `arena_floor_mesh` الداخلية: تغير أقرب رأس مستخدم من `0.8696` م إلى `1.2298` م.
  - `well_contact_ao`: من مربع `4.8 × 4.8` م عند `y = 0.032` إلى حلقة مجوفة `r ∈ [1.52, 2.45]` م عند `y = 0.031`.
  - `well_bbody`: من أسطوانة مصمتة إلى جدار دلو مجوف بسماكة `0.02` م (نفس الأبعاد الخارجية).
  - `well_bwater`: نصف القطر من `0.180` م إلى `0.171` م (موضعه كما هو عند `y = 0.13` محلياً / `1.61` عالمياً).

---

## 6. نتائج اختبارات TypeScript والبناء والتحقق الهندسي

| الاختبار | الأمر / الأداة | النتيجة |
|---|---|---|
| **TypeScript** | `tsc.exe --noEmit` | **نجح (`TSC_EXIT:0`)** — صفر أخطاء |
| **Production Build** | `vite.exe build` | **نجح (`BUILD_EXIT:0`)** في `5.33s` (مع تحذير موجود مسبقاً حول `__dirname` في `vite.config.ts` وحجم الحزمة) |
| **أشعة الرؤية داخل البئر** (`NullEngine`) | 11 شعاعاً رأسياً من `y = 1.10` إلى الأسفل (باستثناء base prototypes غير المرسومة لـ thin instances) | **`11/11` أصابت `well_water_surface` عند `y = -2.200`** |
| **فحص فتحة القاعدة** (`NullEngine`) | أشعة على `castle_foundation_bed` | **`0/7` إصابات داخل الفتحة**، و**`10/10` إصابات تحت الجدران وطوق البئر** |
| **فحص عدم التداخل (مثلثات مرجعية فقط)** | `minUsedVertexR` و`trisInside1.06` | `castle_foundation_bed`: `1.5839` م (`0`) · `arena_floor_mesh`: `1.2298` م (`0`) · `cruciform_cobble_paths`: `1.2298` م (`0`) · `well_circular_plaza`: `1.4000` م (`0`) · `well_contact_ao`: `1.5200` م (`0`) |
| **فحص طي المثلثات (`well_contact_ao`)** | مقارنة `cross.y` مع `well_circular_plaza` | **`cross.y = -0.18451`**, `normY = 1` (يطابق `+Y` في نظام LH) |
| **فحص الدلو المجوف وماء الدلو** | 5 أشعة من فوق فوهة الدلو + فحص جميع شرائط الـ Lathe الخمس | **`5/5` أصابت `well_bwater @ y = 1.610`**، وجميع شرائط الـ Lathe صحيحة (`30/30` لكل شريط: قاع خارجي، جدار خارجي، حافة علوية، جدار داخلي، قاع داخلي) |

---

## 7. نتيجة التحقق البصري وزاوية الرؤية الحالية

> **تصريح واضح:** **لم يُشغَّل المشهد في متصفح فعلي ولم تُلتقط لقطات شاشة بصرية خلال هذه الجولة**؛ تم التحقق هندسياً فقط عبر `NullEngine` (Raycasting + Normals + Vertex Bounds) وفحوص `tsc` و`vite build`. لذا يُنصح بفحص بصري سريع في المتصفح للتأكد من المظهر والإضاءة داخل البئر والدلو.

**ملاحظة حسابية مهمة حول خط الرؤية إلى سطح الماء (`waterY = -2.2` م):**
بعد إزالة كل العوائق الهندسية، أصبحت الفتحة مفتوحة فيزيائياً بالكامل، لكن نظراً لعمق البئر الحقيقي (`3.35` م أسفل حافة الحجر `y = 1.15` م) وقطره الداخلي (`2.04–2.12` م):
- من زاوية **`well` الافتراضية** (`alpha=0.92, beta=1.26, radius=8.4`, الكاميرا عند `(4.8, 4.1, 6.4)`): أعمق نقطة مرئية على الجدار المقابل هي `y ≈ +0.26` م — أي يُرى **الجدار الحجري الداخلي المفتوح والدلو المملوء بالماء**، لكن لا يظهر ماء البئر العميق إلا عند رفع الكاميرا.
- من زاوية **`overview`** (`(14.3, 13.8, 16.3)`): أعمق نقطة مرئية `y ≈ -0.12` م (تحت مستوى الأرض داخل العمق الحجري).
- **لرؤية سطح ماء البئر مباشرةً عند `y = -2.2` م:** يحتاج المستخدم للدوران لأعلى بحيث تكون زاوية الميل `beta ≤ 0.65 rad` تقريباً (مثلاً `beta = 0.65, radius = 8.4` تصل لأعمق من `-2.48` م، أو `beta ≤ 0.30 rad / 16.9°` لرؤية مركز الماء `(0, -2.2, 0)` مباشرةً).

*(لم نرفع `waterY` ولم نغيّر وضعية الكاميرا `well` التزاماً بقيود الحفاظ على أبعاد وارتفاعات وتصميم البئر الحالي والكاميرا).*

---

## 8. مشكلات متبقية (خارج نطاق هذا الإصلاح)

- من زاوية `well` الحالية، يبقى `waterY = -2.2` م عميقاً بحيث يحتاج رفع الكاميرا لرؤيته مباشرةً (طبيعي معمارياً لنسبة العمق للقطر). إذا رغب المستخدم لاحقاً برؤية الماء من الزاوية الافتراضية `well`، يمكن إما تعديل زاوية preset الكاميرا أو رفع `waterY` في مهمة منفصلة.
- قد يظهر الجدار الداخلي للبئر (`well_inner_shaft` بخامة `darkRecessStone`) داكناً جداً أو ينعكس الماء بخفوت بسبب انخفاض الإضاءة داخل العمق — يحتاج مراجعة بصرية في المتصفح.
- بقي تحذير `vite build` غير المرتبط بالإصلاح (`__dirname` في `vite.config.ts`).

---

## 9. تأثير الإصلاح المتوقع على الأداء

- **Draw Calls:** **محايد تماماً (0 زيادة)** — `castle_foundation_bed` دُمج في Mesh واحد، `well_contact_ao` استُبدل بحلقة واحدة (مُجمّدة `freezeWorldMatrix`)، و`well_bbody` مدموج مع `oakDoor`.
- **المثلثات:** زيادة مهملة جداً (أقل من **+300 مثلث** إجمالاً: `+36` للقاعدة، `+94` لحلقة AO، وحوالي `+100` لجدار الدلو الداخلي).
- **تأثير على Intel HD Graphics 520:** **مهمل (0% تأثير ملموس)**، بل يتحسن Overdraw فوق فوهة البئر بعد إزالة غشاء `contactAo` الداخلي.

---

## 10. الملفات الاحتياطية التي تم إنشاؤها

أُنشئت نسخ احتياطية كاملة قبل أي تعديل في المجلد `.backups/well-fix/`:
- [OuterLandscape.ts.bak](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/.backups/well-fix/src/arena/OuterLandscape.ts.bak)
- [ArenaFloor.ts.bak](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/.backups/well-fix/src/arena/ArenaFloor.ts.bak)
- [CentralWell.ts.bak](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/.backups/well-fix/src/architecture/CentralWell.ts.bak)

