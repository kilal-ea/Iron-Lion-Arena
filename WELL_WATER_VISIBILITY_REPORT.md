# تقرير تحسين الرؤية البصرية لماء البئر المركزي (`WELL_WATER_VISIBILITY_REPORT`)

> **تاريخ التنفيذ:** 2026-12-31  
> **المسار:** `C:\Users\KILAL\Desktop\Iron-Lion-Arena`  
> **النطاق:** تحسين خامة ماء البئر وانعكاسه وحركته التموجية، وضبط محدود لوضعية كاميرا `Central Well` فقط.  
> **القيود المحترمة:** بقي مستوى الماء عند **`y = -2.20 m`** تماماً، وبقيت أبعاد البئر وقطره وارتفاع حافته والسقف والجدران والإضاءة العامة وPost-Processing دون أي تغيير.

---

## 1. سبب ضعف رؤية الماء قبل التعديل

### أ) العائق الهندسي الحقيقي من زوايا الرؤية المعتادة (تم التحقق منه بـ `NullEngine`)
فُحصت جميع العوائق (طوق الحجر، الأغطية العلوية، السقف الخشبي `shingles`، العوارض الخشبية، الجملون `well_gable`، الونش، الحبل، والدلو) عبر مصفوفة من **89 نقطة** تغطي سطح الماء عند `y = -2.20 m`:

- **الوضعية السابقة لكاميرا `Central Well`** (`alpha: 0.92, beta: 1.26, radius: 8.4, target: (0, 1.55, 0)` → الكاميرا عند `(4.85, 4.12, 6.36)`):
  - **رؤية الماء المباشرة: `0 / 89` (`0%`)** — محجوبة كلياً بحافة الطوق الحجري (`stone_curb: 89`).
- **تحليل سقف البئر الجملوني (`CentralWell.ts`):**
  - الحافة السفلية للسقف عند `z = ±1.481 m, y = 2.650 m`.
  - حافة الحجر الداخلية العلوية عند `z = ±1.020 m, y = 1.150 m`.
  - أقصى ميل شعاع يمر **تحت السقف وفوق حافة الحجر** هو `3.251`، وهو ما يسمح برؤية سطح الماء العميق (`y = -2.20 m`) **من الجهتين الأمامية/الخلفية (`±Z`)** حتى منتصف البئر (`z ≈ -0.01 m`)!
  - أما من جهتي الجملون الجانبيتين (`±X`) فيحجب السقف المثلث (`well_gable`) والعارضة (`y = 2.78 m`) جزءاً كبيراً من الزوايا المرتفعة.
- **مؤكد:** الدلو والحبل والونش لا يحجبون الهلال الخلفي المرئي للماء من الأمام المائل. العائقان الفعليان هما **الطوق الحجري** (طبيعي لعمق `3.35 m` أسفل الحافة) و**إفريز السقف الخشبي** في الزوايا العالية جداً.

### ب) ضعف خامة الماء السابقة (`MaterialLibrary.ts`)
- كانت قيمة `albedoColor = (0.04, 0.08, 0.10)` قاتمة جداً (شبه سوداء) داخل بئر عميق مظلل لا تصله الشمس مباشرة.
- كانت `bumpTexture.level = 0.16` مسطحة جداً فلا تلتقط تموجات السطح لمعان السماء.
- غياب طبقة `clearCoat` و`indexOfRefraction` و`alpha` جعل انعكاس السماء فوق الماء خافتاً جداً عند الزوايا الحادة.

---

## 2. الملفات التي فُحصت والملفات التي عُدّلت

### الملفات المفحوصة
- [src/materials/MaterialLibrary.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/materials/MaterialLibrary.ts)
- [src/architecture/CentralWell.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/CentralWell.ts)
- [src/camera/CameraController.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/camera/CameraController.ts)
- [src/arena/dimensions.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/dimensions.ts)

### الملفات المعدّلة (3 ملفات فقط)
1. [src/materials/MaterialLibrary.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/materials/MaterialLibrary.ts#L204-L224)
2. [src/architecture/CentralWell.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/CentralWell.ts#L3-L11) و[#L404-L412](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/CentralWell.ts#L404-L412)
3. [src/camera/CameraController.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/camera/CameraController.ts#L38-L47)

---

## 3. تفاصيل التعديلات المنفّذة

### أ) تحسين خامة الماء `materials.wellWater` ([MaterialLibrary.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/materials/MaterialLibrary.ts#L204-L224))
| الخاصية | قبل | بعد | الهدف |
|---|---|---|---|
| `albedoColor` | `(0.04, 0.08, 0.10)` | **`(0.09, 0.25, 0.30)`** | لون ماء نبع طبيعي داكن يبرز بوضوح عن الحجر الفحمي المحيط دون توهج اصطناعي. |
| `metallic` / `roughness` | `0.08` / `0.06` | **`0.16` / `0.07`** | تعزيز لمعان انعكاس السماء عند الزوايا الرأسية المظللة. |
| `indexOfRefraction` | افتراضي (`1.5`) | **`1.333`** | معامل انكسار الماء الحقيقي. |
| `alpha` / `transparencyMode` | مصمت (`1.0`) | **`0.88` / `ALPHABLEND`** | شفافية طفيفة تمنح إحساساً بالعمق المائي فوق قاع البئر (`-4.40 m`) وقاع الدلو. |
| `clearCoat` | معطّل | **مفعّل (`intensity: 0.9`, `roughness: 0.05`, `IOR: 1.333`)** | طبقة انعكاس Fresnel حادة تعكس السماء من `RawCubeTexture` الموجودة مسبقاً دون أي RenderTarget أو MirrorTexture إضافي. |
| `bumpTexture` (`waterNormal`) | `level: 0.16`, `scale: 1×1` | **`level: 0.42`, `scale: 2×2`** | تموجات أدق وأكثر وضوحاً تلتقط بريق السماء فوق السطح. |
| `environmentIntensity` | `1.65` | **`2.8`** | تقوية انعكاس السماء المحيطية داخل البئر المظلل دون إضافة أي ضوء أو Post-Processing. |

*(ملاحظة أداء لـ Intel HD 520: خامة `wellWater` تُستخدم على قرصين صغيرين فقط — `well_water_surface` و`well_bwater` — يشغلان أقل من ~3% من بكسلات الشاشة، لذلك تبقى تكلفة `clearCoat` والشفافية **شبه صفرية** بدون أي نداءات رسم إضافية أو RTT).*

### ب) تحسين حركة التموج المائي ([CentralWell.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/CentralWell.ts#L404-L412))
- استُبدل التحويل غير الآمن `as unknown as { uOffset, vOffset }` بالتحقق الآمن `instanceof Texture` (بعد استيراد `Texture`).
- أُضيفت حركة تموج ثنائية المحور ناعمة ومستمرة بدون أي allocations في حلقة الإطارات:
  ```ts
  materials.waterNormal.uOffset = waterTime * 0.022 + Math.sin(waterTime * 0.27) * 0.015;
  materials.waterNormal.vOffset = Math.sin(waterTime * 0.38) * 0.024 + waterTime * 0.011;
  ```

### ج) تعديل محدود لوضعية كاميرا `Central Well` ([CameraController.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/camera/CameraController.ts#L38-L47))
| المعامل | قبل | بعد |
|---|---|---|
| `alpha` | `0.92` | **`1.32`** |
| `beta` | `1.26` | **`0.52`** |
| `radius` | `8.4` | **`6.8`** |
| `target` | `(0, 1.55, 0)` | **`(0, 0.85, 0)`** |
| موضع الكاميرا | `(4.85, 4.12, 6.36)` | **`(0.84, 6.75, 3.27)`** |
| زاوية قمة السقف / القاعدة داخل FOV (`±25.2°`) | `17.3°` / `15.0°` (مناسب) | **`21.6°` / `14.4°` (مناسب — البئر كامل داخل الإطار)** |
| **نقاط الماء المرئية (`y = -2.20 m`)** | **`0 / 89` (`0%`)** | **`12 / 89` (`13%`)** |

---

## 4. نتائج الاختبارات

| الاختبار | النتيجة |
|---|---|
| **TypeScript (`tsc.exe --noEmit`)** | **نجح (`TSC_EXIT:0`)** — صفر أخطاء |
| **Production Build (`vite.exe build`)** | **نجح (`BUILD_EXIT:0`)** في `5.03s` |
| **ثبات عمق الماء (`NullEngine`)** | `well_water_surface world Y = -2.200` (مطابق لـ `ARENA_DIM.well.waterY = -2.2`) |
| **ثبات ماء الدلو (`NullEngine`)** | `well_bwater world Y = 1.610` |
| **الرؤية الهندسية من `CAMERA_PRESETS.well` الجديد** | **`12 / 89` (`13%`)** مرئية مباشرةً (العوائق المتبقية: `stone_curb: 67`, `central_well_merged_shingles: 10`) |

---

## 5. التحقق البصري وتشغيل المشهد

- تم تشغيل خادم المعاينة المحلي للنسخة المبنية (`dist/`) بنجاح على: **`http://127.0.0.1:4173/`**.
- تم إطلاق وكيل المتصفح لفتح الرابط وفحص وضعية `Central Well` والتقاط صورة، **إلا أن المستخدم ضغط زر Stop في لوحة المتصفح واستحوذ على التبويب (`BROWSER_USER_TAKEOVER`)** أثناء تحميل الصفحة الأولى، لذا توقف الوكيل ولم يتم التقاط لقطة شاشة آلية.
- **بقي خادم المعاينة المحلي يعمل** على `http://127.0.0.1:4173/` حتى يتمكن المستخدم من الفحص البصري المباشر فوراً في المتصفح.

---

## 6. القيود المتبقية وملاحظات صادقة

1. **مقايضة طبيعية في زاوية `Central Well`:** من الوضعية الجديدة المرتفعة `(0.84, 6.75, 3.27)` يظهر هلال واضح من سطح الماء العميق عند `y = -2.20 m`، لكن **سطح الدلو المعلّق (`y = 1.61 m`) يحجبه السقف الخشبي (`y = 3.135 m`) من هذه الزاوية العليا**. عند خفض الكاميرا يدوياً للنظر تحت السقف يظهر الدلو المفتوح وماؤه فوراً.
2. **مساحة الماء المرئية (~13%):** هذه هي أقصى رؤية خارجية تقريبية ممكنة مع الحفاظ على عمق `-2.20 m` وقطر البئر `2.12 m` وارتفاع السقف الحالي مع إبقاء البئر كاملاً داخل إطار الكاميرا. رؤية كامل قرص الماء تتطلب الدوران أعلى من مستوى السقف أو الاقتراب تحت الإفريز.
3. **التحقق اللوني النهائي:** قد تبدو درجة `albedoColor` و`environmentIntensity = 2.8` أغمق أو أفتح قليلاً داخل المتصفح تبعاً لإعداد الإضاءة (`Afternoon / Noon / Overcast`) وجودة انعكاس `RawCubeTexture` (`64×64`)، لذا يُنصح بتأكيدها بصرياً عبر `http://127.0.0.1:4173/`.

---

## 7. النسخ الاحتياطية المنشأة

حُفظت نسخ احتياطية قبل التعديل في `.backups/well-water-visibility/`:
- [MaterialLibrary.ts.bak](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/.backups/well-water-visibility/src/materials/MaterialLibrary.ts.bak)
- [CentralWell.ts.bak](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/.backups/well-water-visibility/src/architecture/CentralWell.ts.bak)
- [CameraController.ts.bak](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/.backups/well-water-visibility/src/camera/CameraController.ts.bak)
