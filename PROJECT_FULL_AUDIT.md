# التدقيق التقني الشامل لمشروع Iron Lion Arena

> **تاريخ الفحص:** 2026-12-31  
> **مسار المشروع:** `C:\Users\KILAL\Desktop\Iron-Lion-Arena`  
> **حالة Git:** `b1c392f feat: Add Iron Lion Arena 3D fortress courtyard application`  
> **نطاق المهمة:** تحليل وتوثيق فقط (لم يتم تعديل أي ملف أصلي من ملفات المشروع، باستثناء إنشاء هذا التقرير).  
> **الجهاز المستهدف للأداء:** Intel Core i5-6300U · Intel HD Graphics 520 · 16 GB RAM · 1920×1080  

---

## ملخص تنفيذي سريع

مشروع **Iron Lion Arena** هو تطبيق ويب ثلاثي الأبعاد يعرض **فناء قلعة قروسطية مغلق (40 × 40 م)** مع أربعة جدران حجرية مستمرة (بارتفاع 15 م)، وأربعة أبراج ركنية مربعة مسطحة السقف (18–19.35 م)، وبوابة جنوبية رئيسية بشعار الأسد الحديدي (South Gatehouse)، وبئر مركزي حجري ذي سقف خشبي، وشبكة ممرات مرصوفة متصالبة، وعشب وأزهار وفراشات متحركة.

البنية المعمارية للمشروع **منظمة ونظيفة وقابلة للتطوير**، واجتاز المشروع فحص TypeScript (`tsc.exe --noEmit`) **بصفر أخطاء (`EXIT:0`)**. غير أن الفحص الفعلي للكود والخامات والصور كشف عن **عدة عيوب هندسية وبصرية وأدائية مؤكدة** يمكن إصلاحها دون إعادة بناء المشروع أو زيادة كبيرة في استهلاك GPU، وأبرزها:

1. **إغلاق بئر الماء بالكامل** بواسطة `castle_foundation_bed` عند ارتفاع `y = -0.22` م، مما يمنع رؤية العمق (`-4.4` م) والماء (`-2.2` م).
2. **إغلاق دلو البئر من الأعلى** (أسطوانة مصمتة) مما يخفي سطح الماء داخله.
3. **دفن أبواب الأبراج الركنية (`twr_gdoor`, `twr_wdoor`) ومزاغلها (`twr_slit_*`) بالكامل** داخل سُمك الجدارين الشرقي والغربي (`west_wall` / `east_wall`).
4. **تشوه ظلال التماس الأرضية (`contactAo`)**: شرائط الجدران تمطّ تدرجاً دائرياً على مساحة `39.6 × 1.9` م، ودائرة البئر `well_contact_ao` تغطي فتحة البئر نفسها.
5. **أزمة Draw Calls من الفراشات**: ~112 نداء رسم في وضع Medium (و~176 في High) بسبب إنشاء 4 Meshes منفصلة لكل فراشة، مقابل ~25–30 نداء رسم لباقي المشهد بأكمله.
6. **تغيير الجودة (`setQuality`) لا يحدّث كثافة العشب**، فيبقى عدد المثلثات ثابتاً عند 119,952 مثلثاً حتى عند اختيار `Low`.
7. **حزمة المعالجة اللاحقة (`DefaultRenderingPipeline`) مفرطة** على معالج Intel HD Graphics 520 عند 1080p (HDR + MSAA 2×/4× + FXAA + Bloom + Sharpen + `adaptToDeviceRatio`).
8. **وجود كود وأصول ميتة (~5.3 MB من الصور غير المستخدمة)** تُنسخ إلى `dist/` عند البناء عبر `vite.config.ts`.

---

## 1. تحليل بنية المشروع

### 1.1 شجرة المجلدات والملفات

```text
Iron-Lion-Arena/
├── index.html                        # نقطة دخول HTML + تحميل خطوط Google Fonts (Cinzel, Manrope, JetBrains Mono)
├── package.json                      # الاعتماديات والسكربتات (Babylon.js 9.40, React 19, Vite 8.3, TS 7.0.2)
├── tsconfig.json                     # إعدادات TypeScript (ES2022, bundler, noEmit, skipLibCheck)
├── vite.config.ts                    # إعداد Vite + Tailwind v4 + plugin نسخ src/assets إلى dist/src/assets
├── metadata.json                     # بيانات تعريف Google AI Studio
├── .env.example                      # قالب متغيرات البيئة (GEMINI_API_KEY, APP_URL - غير مستخدمة بالكود)
├── .gitignore
├── bun.lock
├── public/
│   └── assets/
│       ├── aistudio/
│       │   └── Gemini_Generated_Image_29e8af2fe780bff2_60218964.jpeg  # الصورة المرجعية المعتمدة (غير مستخدمة برمجياً)
│       └── textures/                 # 4 مجموعات PBR فوتوغرافية نشطة (12 ملفاً)
│           ├── limestone_wall_{albedo.jpg, normal.png, orm.png}
│           ├── limestone_plinth_{albedo.jpg, normal.png, orm.png}
│           ├── limestone_trim_{albedo.jpg, normal.png, orm.png}
│           └── cobble_path_{albedo.jpg, normal.png, orm.png}
└── src/
    ├── main.tsx                      # تصيير React (بدون StrictMode)
    ├── index.css                     # أنماط Tailwind v4 + الخطوط + focus-visible + reduced-motion
    ├── App.tsx                       # الغلاف الرئيسي (دورة حياة بناء الحلبة، شاشة التحميل، فقدان السياق، HUD)
    ├── assets/
    │   └── images/                   # 4 صور JPEG خام (4.3 MB) غير مستوردة بأي ملف لكن تُنسخ لـ dist!
    │       ├── cobble_path_albedo_1798625911693.jpg
    │       ├── limestone_plinth_albedo_1798625910816.jpg
    │       ├── limestone_trim_albedo_1798625910738.jpg
    │       └── limestone_wall_albedo_1798625909722.jpg
    ├── engine/
    │   ├── createEngine.ts           # تهيئة WebGPU ثم التراجع لـ WebGL2 / WebGL + أحداث resize وفقدان السياق
    │   └── types.ts                  # الأنواع المشتركة وملفات الجودة QUALITY_PROFILES (low/medium/high)
    ├── arena/
    │   ├── dimensions.ts             # مصدر الحقيقة الواحد للأبعاد ARENA_DIM
    │   ├── buildArena.ts             # المنسّق الرئيسي (Orchestrator) وحلقة الرندر وواجهة ArenaController
    │   ├── ArenaFloor.ts             # الأرضية (92×92)، خريطة الارتفاعات، الممرات المرصوفة، حلقة البئر، AO وطحالب
    │   └── OuterLandscape.ts         # قاعدة أساس صلبة أسفل الجدران فقط (تسبّب مشكلة إغلاق قاع البئر!)
    ├── architecture/
    │   ├── beveledGeometry.ts        # توليد الصناديق المشطوفة، الأحجار الإسفينية الدائرية، وتلوين التجوية AO بالرؤوس
    │   ├── mergeStatic.ts            # أداة دمج Meshes الثابتة حسب الخامة (غير مستخدمة!)
    │   ├── StoneWalls.ts             # الجدران الأربعة، الدعائم، الممرات الخشبية، الأبراج الأربعة، الأبواب والشبابيك
    │   ├── SouthGate.ts              # البوابة الجنوبية القوطية، شعار الأسد، المشط الحديدي، الأبواب والفوانيس
    │   └── CentralWell.ts            # البئر المركزي، الطوق الحجري، السقف الخشبي، البكرة والحبل والدلو والماء
    ├── materials/
    │   ├── noise.ts                  # مولدات ضوضاء حتمية (Mulberry32, FBM, Tileable FBM, Voronoi)
    │   ├── MaterialLibrary.ts        # إدارة جميع خامات PBRMaterial وتحميل/توليد وتنظيف الخامات
    │   ├── textureGenerator.ts       # مولدات خامات إجرائية (بعضها نشط وبعضها ميت) + ورقة اللبلاب وشعار الأسد بـ Canvas2D
    │   ├── texturePixelGenerators.ts # نسخة مكررة/ميتة من مولدات الخامات الإجرائية (غير مستخدمة)
    │   └── textureWorker.ts          # Web Worker ميت لتوليد الخامات (غير مستخدم)
    ├── vegetation/
    │   ├── VegetationSystem.ts       # العشب (thin instances) + 96 خصلة متمايلة + البرسيم + الأزهار + اللبلاب + الشجيرات
    │   └── ButterflySystem.ts        # 48 فراشة (4 أنواع أوروبية) مع آلة حالة وحركة أجنحة وظلال ساقطة
    ├── lighting/
    │   ├── SkyDome.ts                # قبة السماء الإجرائية + خريطة IBL مكعبة (RawCubeTexture 64×64)
    │   └── LightingSystem.ts         # الشمس، الإضاءة المحيطية، ضوء الملء، ShadowGenerator، وPipeline المعالجة اللاحقة
    ├── camera/
    │   └── CameraController.ts       # ArcRotateCamera + 6 وضعيات كاميرا + انتقال سلس (ease-out tween)
    └── components/
        └── ArenaHUD.tsx              # واجهة المستخدم (العنوان، قائمة الإعدادات، شريط وضعيات الكاميرا)
```

### 1.2 وظيفة كل نظام وطريقة الارتباط بينها

```mermaid
flowchart TD
    App["App.tsx"] --> Build["arena/buildArena.ts"]
    Build --> Engine["engine/createEngine.ts"]
    Build --> Mats["materials/MaterialLibrary.ts"]
    Build --> Floor["arena/ArenaFloor.ts"]
    Build --> Outer["arena/OuterLandscape.ts"]
    Build --> Walls["architecture/StoneWalls.ts"]
    Build --> Gate["architecture/SouthGate.ts"]
    Build --> Well["architecture/CentralWell.ts"]
    Build --> Veg["vegetation/VegetationSystem.ts"]
    Build --> BF["vegetation/ButterflySystem.ts"]
    Build --> Cam["camera/CameraController.ts"]
    Build --> Light["lighting/LightingSystem.ts"]

    Dim["arena/dimensions.ts"] --> Floor & Outer & Walls & Gate & Well & Veg & BF
    Bev["architecture/beveledGeometry.ts"] --> Walls & Gate & Well
    Noise["materials/noise.ts"] --> Floor & Bev & Walls & Well & Veg & BF & Sky & TexGen
    TexGen["materials/textureGenerator.ts"] --> Mats
    Sky["lighting/SkyDome.ts"] --> Light
    Types["engine/types.ts"] --> App & Build & Engine & Light & HUD

    App --> HUD["components/ArenaHUD.tsx"]
    HUD -.->|Callbacks| Build
    Light -->|shadowCasters| Walls & Gate & Well
    Floor -->|getHeight, isOnPath| Veg & BF
    Veg -->|flowerAnchors| BF
```

### 1.3 الملفات المركزية التي تتحكم في بناء الحلبة

| الملف | الدور المركزي |
|---|---|
| [dimensions.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/dimensions.ts) | **مصدر الحقيقة الواحد** لكل الأبعاد الحقيقية (بالمتر). أي تغيير فيه يؤثر على كل الأنظمة معاً. |
| [buildArena.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/buildArena.ts) | يبني الأنظمة بالترتيب، يربط دوال الأرضية (`getHeight`, `isOnPath`) ومرشحات الظل (`shadowCasters`)، ويدير حلقة الرندر و`dispose()`. |
| [MaterialLibrary.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/materials/MaterialLibrary.ts) | نقطة التحكم الوحيدة في جميع خامات المشهد ومقاييسها وقوة الـ Bump/AO. |
| [LightingSystem.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/lighting/LightingSystem.ts) + [SkyDome.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/lighting/SkyDome.ts) | يتحكمان في الشمس، الظلال، الضباب، السماء، IBL، وColor Grading وBloom. |
| [ArenaFloor.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/ArenaFloor.ts) | يحدد ارتفاع التضاريس وقناع الممرات الذي تعتمد عليه النباتات والفراشات. |

### 1.4 الملفات التي يمكن تعديلها بأمان دون كسر بقية الأنظمة

- **`src/components/ArenaHUD.tsx`** و**`src/index.css`**: معزولة بصرياً وتعمل فقط عبر props وcallbacks.
- **`src/camera/CameraController.ts`**: يمكن تعديل وضعيات الكاميرا أو إضافة تصادمات دون لمس الهندسة (مع الحفاظ على `CameraPresetId`).
- **`src/architecture/SouthGate.ts`**: معزول هندسياً ما دام يحافظ على أبعاد الفتحة وموقع `root` عند `(0, 0, -20)`.
- **`src/architecture/CentralWell.ts`**: معزول بشرط الإبقاء على `updateWater` وموقعه `(0, 0, 0)` وتوافق `outerRadius`/`innerRadius`.
- **`src/vegetation/ButterflySystem.ts`**: معزول تماماً (يمكن تحويله إلى thin instances دون لمس أي نظام آخر).
- **`src/lighting/SkyDome.ts`**: معزول بشرط الإبقاء على واجهة `SKY_PALETTES` و`applyPreset`.
- **`src/materials/textureGenerator.ts`**: تعديل المولدات النشطة فقط لا يؤثر على الهندسة.

### 1.5 ملفات وأصول واعتماديات غير مستخدمة (ميتة)

| العنصر | المسار / السطر | الحالة المؤكدة |
|---|---|---|
| أداة دمج | [mergeStatic.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/mergeStatic.ts#L8) | غير مستوردة؛ كل ملف معماري يكرر كود `Mesh.MergeMeshes` يدوياً. |
| خامة حجرية | [MaterialLibrary.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/materials/MaterialLibrary.ts#L29) (`flagstoneSlab`) | تُنشأ وتُخزَّن لكن لا يستخدمها أي Mesh. |
| مولدات إجرائية | [textureGenerator.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/materials/textureGenerator.ts#L149) (`generateAshlarStoneMaps`, `generateCarvedStoneMaps`, `generateCobblePathMaps`) | غير مستخدمة منذ الانتقال للخامات الفوتوغرافية. |
| Worker + مولدات | [textureWorker.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/materials/textureWorker.ts), [texturePixelGenerators.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/materials/texturePixelGenerators.ts) | غير مستوردين بأي مكان. |
| صور خام | `src/assets/images/*.jpg` (4 ملفات، ~4.3 MB) | غير مستوردة، وتُنسخ إلى `dist/src/assets/` عند البناء ([vite.config.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/vite.config.ts#L28-L40)). |
| صورة مرجعية | `public/assets/aistudio/Gemini_Generated_Image_*.jpeg` (~1.0 MB) | غير مستخدمة برمجياً؛ تُنشر داخل `dist/`. |
| حزم npm | [package.json](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/package.json#L15-L19) (`@google/genai`, `express`, `dotenv`, `@types/express`) | غير مستوردة في `src/` (بقايا قالب AI Studio). |

---

## 2. تحليل التصميم والهندسة ثلاثية الأبعاد

### 2.1 أرضية الحلبة وأبعادها ([ArenaFloor.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/ArenaFloor.ts), [dimensions.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/dimensions.ts))

- **الأبعاد:** `40 × 40` م (`x, z ∈ [-20, +20]`، مساحة `1,600 م²`).
- **الشبكة الأرضية (`arena_floor_mesh`):** `92 × 92` خلية (~0.435 م/خلية)، بتضاريس خفيفة متدرجة (`±0.06` م + تموج `±0.015` م + تصريف خفيف عند الجدران `+0.04` م) ومثبّتة أفقياً حول البئر (`r < 4.75` م) والبوابة.
- **ثقب البئر:** تُحذف المثلثات داخل `wellHoleR = innerRadius * 0.94 ≈ 0.996` م وتُخفض الرؤوس المجاورة إلى `y = -0.26` م ([ArenaFloor.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/ArenaFloor.ts#L77-L92)).
- **الممرات المرصوفة المتصالبة (`cruciform_cobble_paths`):** نفس شبكة `92 × 92` مرفوعة بسلاسة `lift = smoothRange(0.24, 0.72, pm) * 0.044 - 0.018` فوق العشب لتفادي الحواف الحادة.
- **الساحة الدائرية حول البئر (`well_circular_plaza`):** حلقة مجوفة بـ 48 قطاعاً (`rIn = 1.40` م، `rOut = 4.21` م)، عند `y = 0.029 → 0.022` م، متطابقة مع إحداثيات UV العالمية للممرات (`x * 0.34, z * 0.34`).
- **ملاحظة تداخل/ظل (مؤكد):**
  - `well_contact_ao` ([ArenaFloor.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/ArenaFloor.ts#L250-L253)) لوح `4.8 × 4.8` م عند `y = 0.032` م (أعلى من الساحة `0.029` م)، ويضع غشاءً أسود شفافاً (`alpha = 0.42`) فوق فوهة البئر نفسها.
  - `wall_base_ao_0..3` ([ArenaFloor.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/ArenaFloor.ts#L256-L268)) تمطّ نسيجاً دائرياً (`generateContactAoTexture`) على شرائط رفيعة بطول `39.6 × 1.9` م، فتتكون بقعة بيضاوية تتلاشى قبل الزوايا تماماً. (ملاحظة أيضاً: الحقل `rot: 0` في السطر 257–260 معرّف لكنه غير مستخدم).
  - **ثغرة بئر خطيرة (مؤكد):** في [OuterLandscape.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/OuterLandscape.ts#L18-L23)، صندوق `castle_foundation_bed` بارتفاع `0.4` م وموقعه `y = -0.42` م، أي أن **سطحه العلوي عند `y = -0.22` م** ويمتد تحت الفناء بأكمله، فيسدّ فتحة البئر (`y = -0.26` م) ويحجب العمق (`-4.4` م) والماء (`-2.2` م) كلياً.

### 2.2 الجدران والأبراج الركنية ([StoneWalls.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/StoneWalls.ts))

- **الجدران الساترة الأربعة:** سُمك `2.5` م، طول `47` م (تتداخل مع الأبراج لإلغاء الفجوات)، جسم الجدار حتى `13.55` م، شرفات (`merlons`) حتى `15.0` م.
- **الدعائم المتدرجة (Stepped Buttresses):** 3 طبقات متراجعة مع أغطية مائلة (`carvedTrim`) وحواف متآكلة خفيفة (`wear = 0.015–0.018`). 4 دعائم في كل من الشمال/الشرق/الغرب ودعامتان في الجنوب.
- **الممرات الدفاعية الخشبية (Wall-Walk / Allure):** عند `y = 11.45` م، عمق `1.48` م، درابزين مزدوج، عوارض عرضية، دعامات مائلة بزاوية `-0.78` راديان، ورباطات حديدية وقواعد حجرية كل `1.95` م.
- **الأبراج الركنية الأربعة:** مربعة `6.8 × 6.8` م، ارتفاع `18.0` م (قمة الشرفات `19.35` م)، مراكزها عند `(±20.85, 0, ±20.85)`، بـ quoining حجري على الزاوية الداخلية.
- **عيب هندسي مؤكد وخطير في الأبراج الركنية ([StoneWalls.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/StoneWalls.ts#L347-L352), [#L417-L433](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/StoneWalls.ts#L417-L433)):**
  - `west_wall` يمتد عبر `world x ∈ [-22.5, -20.0]` و`z ∈ [-23.5, +23.5]` (`totalLen = 47` م). و`east_wall` يمتد عبر `world x ∈ [+20.0, +22.5]` و`z ∈ [-23.5, +23.5]`.
  - أبواب الأبراج (`twr_gdoor_0..3`, `twr_wdoor_0..3`) بعرض `1.48` م موضوعة عند مركز البرج على المحور X (`world x = ±20.85`)، أي أنها تمتد بين `x ∈ [-21.59, -20.11]` و`[+20.11, +21.59]`.
  - **النتيجة:** جميع الأبواب الأرضية والعلوية للأبراج الأربعة **مدفونة بنسبة 100% داخل سُمك الجدارين الشرقي والغربي** ولا تُرى أبداً!
  - الأمر نفسه ينطبق على المزاغل (`twr_slit_z`, `twr_slit_mid_z` عند `x = ±20.85` و`twr_slit_x`, `twr_slit_mid_x` عند `z = ±20.85`) التي تقع داخل الجدران الساترة الأربعة.
  - إضافةً إلى ذلك: الباب العلوي `twr_wdoor` موضوع عند `y = 11.87` م بينما سطح الممر الخشبي `walkwayY = 11.45` م (أعلاه `11.54` م)، والتعليق في السطر 425 يذكر *"with tiny 3-step landing!"* لكن **لا توجد أي درجات مبنية**!
- **مزاغل الشرفات (`ms_${mIdx}`):** في [StoneWalls.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/StoneWalls.ts#L338)، ليست فتحات مخترقة فعلياً في الحجر بل مجرد صناديق داكنة (`darkRecessStone`) بسُمك `0.14` م ملتصقة على الوجه الداخلي.
- **ملاحظة تداخل:** `south_wall_plinth` ([StoneWalls.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/StoneWalls.ts#L233-L237)) يصل داخلياً إلى `x = ±5.1` م بينما أعمدة البوابة الخارجية عند `x = ±5.3` م (تداخل غير مرئي 20 سم داخل البوابة).

### 2.3 البوابة الجنوبية ([SouthGate.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/SouthGate.ts))

- **الكتلة:** عرض `10.6` م، عمق `4.2` م (`z ∈ [-22.55, -18.35]` بارزة `1.65` م داخل الفناء)، ارتفاع `15.8` م (شرفات `17.2` م).
- **القوس القوطي:** فتحة `5.4` م، نقطة الارتكاز `springY = 4.15` م، القمة `apexY = 6.85` م، بطوقين حجريين (`19` + `21` حجر عقد voussoir) وSpandrels مخصصة.
- **المشط الحديدي (Portcullis):** مرفوع عند `pBot = 4.1` م، بمسامير سفلية هرمية وقضبان أفقية.
- **الأبواب الخشبية المزدوجة:** مصممة بهندسة مخصصة تتبع القوس القوطي، مع أشرطة ومسامير حديدية ومقابض حلقية.
- **نقاط ضعف بصرية/هندسية:**
  - **درع الأسد (`gate_lion_shield`):** [SouthGate.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/SouthGate.ts#L201-L203) مجرد صندوق `CreateBox` (`1.85 × 2.15 × 0.24` م) بلا شكل درع ثلاثي الأبعاد، ويُلصق نسيج الأسد على جميع الأوجه الستة للصندوق (بما فيها الجوانب والأعلى والأسفل!).
  - **ملاحظة برمجية تحتاج اختباراً:** في [SouthGate.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/SouthGate.ts#L361-L369)، يتم استدعاء `merged.setParent(root)` ثم مباشرةً `applyStoneWeatheringVertexColors(merged, ...)`. لأن `Mesh.MergeMeshes` يخبز الرؤوس بالإحداثيات العالمية، فإن أي تأخر في تحديث `getWorldMatrix()` قد يزيح تلوين التجوية بمقدار `z = -20` م (يحتاج فحصاً بصرياً/برمجياً وقت التشغيل).
  - **الشعار والفوانيس:** الفوانيس (`gate_lant_*`) بدون زجاج/توهج خافت أو إضاءة، وإبراز الفوانيس بسيط جداً.

### 2.4 البئر المركزي ([CentralWell.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/CentralWell.ts))

- **الطوق الحجري:** 5 مداميك متراكبة × 18 حجراً إسفينياً مشطوفاً (`90` مثيل thin instance) + طوق قاعدة (`18`) + أغطية علوية (`14`) = `122` حجراً دائرياً بتباين لوني جيد.
- **السقف الخشبي والونش:** عارضان خشبيان مع دعامات مائلة، 10 روافد مائلة، ألواح سقف قرميدية خشبية، غطاء علوي (`ridgeCap`)، أسطوانة ونش بذراع كرنك حديدي ومقبض خشبي، عجلة مسننة (`ratchet`)، وحبل ملفوف بـ 7 حلقات torus.
- **عيوب مؤكدة:**
  - **قاع البئر محجوب** عند `y = -0.22` م بسبب `castle_foundation_bed` (انظر 2.1).
  - **الدلو مصمت من الأعلى:** [CentralWell.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/CentralWell.ts#L343-L350) يستخدم `MeshBuilder.CreateCylinder` الافتراضي (مغلق من القمة والقاع) بينما قرص الماء `bWater` موضوع داخله عند `y = 0.13` م (تحت الغطاء العلوي `y = 0.195` م)، فالماء **غير مرئي نهائياً**.
  - **ملاحظة:** `well_gable` (`±1.48` م) مثلثان مسطحان بسماكة صفرية مرسومان بخامة `oakDoor` المخصصة لألواح الأبواب العمودية.

### 2.5 العشب والأزهار واللبلاب والفراشات ([VegetationSystem.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/vegetation/VegetationSystem.ts), [ButterflySystem.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/vegetation/ButterflySystem.ts))

- **العشب:** 4 نماذج (`lush`: 10 أوراق، `broad`: 8 أوراق، `tall`: 7 أوراق، `sway`: 6 أوراق). تم التحقق من الأعداد الفعلية عبر تنفيذ نفس المعادلات بـ `tsx`:
  - `low` (`0.48`): **2,052 خصلة** (`72,892` مثلثاً)
  - `medium` (`0.78`): **3,380 خصلة** (`119,952` مثلثاً)
  - `high` (`1.00`): **4,266 خصلة** (`152,408` مثلثاً)
  - *ميزة إيجابية:* 96 خصلة متمايلة فقط تُحدَّث في الـ CPU كل إطار (`6 KB/frame`).
- **الأزهار والبرسيم:** أقحوان (7 بتلات)، حوذان (5 بتلات)، برسيم (4 بتلات)، بنموذج بسيط من مثلثات مسطحة ذات Vertex Colors (بدون textures).
- **اللبلاب (`ivyClusters`) — عيب مؤكد:** في [VegetationSystem.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/vegetation/VegetationSystem.ts#L497-L513)، توضع بطاقات اللبلاب المسطحة على بُعد **`0.36–0.46` م بعيداً عن وجه الجدار** (فوق القاعدة البارزة `0.28` م التي تنتهي عند `y = 1.15` م)، مما يجعل الأوراق **تبدو طافية أمام الحجر** عند النظر بزوايا جانبية! كما أن كل البطاقات مسطحة موازية للجدار وتفتقر لتفاصيل السيقان والأغصان المتفرعة.
- **الفراشات:** 4 أنواع أوروبية (`brimstone`, `white`, `tortoiseshell`, `common_blue`) برسومات إجرائية `64×64` وحركة أجنحة وحالات طيران (cruising / hovering / landing / resting / takeoff).
  - **عيب هندسي/سلوكي (مؤكد):** `pickTarget` ([ButterflySystem.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/vegetation/ButterflySystem.ts#L270)) يتجنب منطقة البئر (`r < 3.6` م)، لكن **التوجيه المستمر في `update()` لا يتجنب البئر**، فيمكن للفراشات اختراق جدار البئر وسقفه.
  - **عيب ظل (مؤكد):** إزاحة ظل الفراشة في السطر 462 ثابتة `(+heightAbove * 0.22, ..., +heightAbove * 0.18)` ولا تتطابق مع اتجاه الشمس عند تغيير `Afternoon / Noon / Overcast`.

### 2.6 التكرار الهندسي والبصري وجودة النماذج

- جميع الأشكال الحجرية تستخدم `createBeveledBoxMesh` (مشطوفة الحواف وليست صناديق حادة)، وهو خيار جيد يلتقط اللمعان الطبيعي.
- **نقاط التكرار البصري:**
  - تكرار `limestone_wall_albedo.jpg` أفقياً عبر جدار `47` م (~7.3 مرات مع `uvTileMeters = 6.4` م) يُظهر بعض الأحجار الرمادية المميزة بشكل دوري رغم تلوين التجوية بالرؤوس (`applyStoneWeatheringVertexColors`).
  - تشابه `cruciform_cobble_paths` على المسارات الطويلة بسبب صفوف الأحجار الشبه-عمودية الظاهرة في صورة الخامة.
  - **خارج الأسوار:** عند النظر من وضع `plan` أو الزوم للخارج، تظهر حواف قاعدة `castle_foundation_bed` مربعة مسطحة عائمة بلا سياق (مقصود بالتصميم الداخلي، لكن زاوية الكاميرا `upperRadiusLimit = 112` تسمح برؤية ذلك بوضوح).

---

## 3. تحليل الخامات والواقعية

### 3.1 الخامات الفوتوغرافية النشطة (`public/assets/textures/`)

تم فحص **الأبعاد الفعلية**، **الصور المرئية** (للملفات الأساسية)، و**إحصاءات قنوات ORM** (`R=AO, G=Roughness, B=Metallic`):

| المجموعة | الأبعاد | حجم القرص (albedo / normal / orm) | VRAM تقريبي (مع mipmaps) | متوسط R (AO) / المدى | متوسط G (Roughness) / المدى | ملاحظات الفحص الفعلي |
|---|---|---|---|---|---|---|
| `limestone_wall` | `1024×512` (2:1) | 221 KB / 1.45 MB / 693 KB | ~8.0 MB | `237.9` (0.93) / `148–255` | `207.1` (0.81) / `189–250` | واقعية جداً، لكن لونها **أكثر اصفراراً وسطوعاً ونظافة** من الصورة المرجعية المعتمدة، مع أحجار رمادية مميزة تتكرر أفقياً. |
| `limestone_plinth` | `1024×1024` | 525 KB / 2.82 MB / 1.47 MB | ~16.0 MB | `227.5` (0.89) / `138–255` | `218.4` (0.86) / `192–250` | **ممتازة جداً** (مونة عميقة، طحالب، شقوق). لكن `MaterialLibrary.ts:101` يرفع `albedoColor` إلى `(1.38, 1.35, 1.24)` لتفتيحها! |
| `limestone_trim` | `512×512` | 82 KB / 675 KB / 279 KB | ~4.0 MB | **`252.6` (0.99)** / `207–255` | **`191.3` (0.75)** / `185–229` | **مسطحة التباين في AO والخشونة** مما يجعل الأغطية والحواف (`carvedTrim`) وأحجار البئر تبدو أنظف/أنعم من اللازم. |
| `cobble_path` | `1024×1024` | 524 KB / 2.87 MB / 1.39 MB | ~16.0 MB | `227.6` (0.89) / `143–255` | `207.3` (0.81) / `175–250` | ممتازة وواقعية (طحالب وتراب بين الحجارة) مع اصطفاف عمودي طفيف يظهر عند التبليط الطويل. |

- **توافق قنوات PBR:** `MaterialLibrary.ts:279-281` مهيأ بشكل صحيح (`R=AO, G=Roughness, B=Metallic`, `useRoughnessFromMetallicTextureAlpha = false`, `metallic = 1.0`, `roughness = 1.0`).
- **Normal Maps:** من فحص `limestone_wall_normal.png` يتضح أنها بتنسيق **OpenGL (+Y للأعلى - حواف عليا خضراء)**، وهذا يطابق Babylon.js الافتراضي مع `invertY = true`.
- **Metallic:** كل الخامات الحجرية تحتوي `B = 0` بشكل سليم فيزيائياً.

### 3.2 الخامات الإجرائية النشطة (`textureGenerator.ts`)

| الخامة | الدقة | PBR Maps | التقييم |
|---|---|---|---|
| `meadowGround` | `512×512` | Albedo + Normal + ORM | مقبولة كقاعدة تحت العشب، لكنها إجرائية ناعمة وتظهر كمناطق مسطحة في الجيوب الترابية المكشوفة. |
| `oakDoor` / `oakTimber` | `512×512` (×2) | Albedo + Normal + ORM | جيدتان تنظيمياً، لكن عروق الخشب باستخدام `Math.sin` مع ضوضاء منخفضة الأوكتافات (2 octaves) تعطي مظهراً مرسوماً/اصطناعياً عن قرب. |
| `roofShingles` | `512×512` | Albedo + Normal + ORM | مقبولة من بعيد، لكن حواف الألواح ناعمة (`smoothRange`) بلا تشققات خشبية دقيقة أو طحالب حقيقية. |
| `forgedIron` | `256×256` | Albedo + Normal + ORM | دقة منخفضة للأبواب والحلقات عن قرب، وتباين الصدأ واللمعان بسيط. |
| `hempRope` | `128×128` | Albedo + Normal + ORM | نمط `Math.sin` منتظم جداً، يبدو كخطوط مائلة عن قرب. |
| `lionCrest` | `256×256` | Albedo + Bump (بدون ORM) | **سبب رئيسي للمظهر الكرتوني على البوابة**: مرسوم ببدائيات Canvas 2D مسطحة (دائرة للرأس، منحنيات بسيطة) دون ملمس حجر أو تجوية. |
| `leafCard` | `256×256` | Albedo + Bump (بدون ORM) | أوراق مرسومة بـ Canvas 2D بتدرج لوني بسيط، وحواف normal مستخرجة من alpha فقط. |
| `grassBlade` | بدون نسيج | Vertex Color فقط | **سبب رئيسي لمظهر العشب البلاستيكي عن قرب**: شرائط بلون موحد دون نسيج أو شفافية ضوئية (translucency/subsurface). |
| `waterNormal` | `128×128` | Normal فقط | بسيطة ومناسبة لقعر البئر بعد إصلاح انسداده. |

### 3.3 أسباب المظهر الكرتوني/الاصطناعي وكيفية الوصول للواقعية

1. **كسر حفظ الطاقة في `albedoColor`:** قيم تتجاوز `1.0` في [MaterialLibrary.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/materials/MaterialLibrary.ts#L101) (`ashlarLowerWall: 1.38, 1.35, 1.24`), [#L121](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/materials/MaterialLibrary.ts#L121) (`cobblePath: 1.04`), و[#L181](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/materials/MaterialLibrary.ts#L181) (`grassBlade: 1.06, 1.05, 0.92`) مضافاً إليها ألوان رؤوس عشب تصل إلى `1.32` ([VegetationSystem.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/vegetation/VegetationSystem.ts#L326)). هذا يضخّم السطوع ويفقد التفاصيل في الإضاءة المباشرة.
2. **فجوة لونية بين الحجر والمرجع:** `limestone_wall_albedo.jpg` دافئة ومصفرة وأنظف من المرجع (الذي يميل للرمادي الرملي المعتّق بمونة أعمق).
3. **بطء وتنعيم `limestone_trim`:** غياب تباين AO/Roughness الحقيقي يظهر على حواف الشرفات والدعائم.
4. **بدائية الخامات الإجرائية في العناصر البطولية (Hero Assets):** شعار الأسد، خشب البوابة والسقف، اللبلاب، والعشب كلها بدون خامات فوتوغرافية حقيقية.
5. **غياب تدرجات التجوية الحقيقية في الـ IBL:** `RawCubeTexture` بحجم `64×64` غير مفلترة مسبقاً (`PMREM`) تعطي انعكاسات حديد وماء تقريبية جداً.

> **توصية:** معادلة `albedoColor` لتبقى `≤ 1.0` (وتعديل سطوع `limestone_plinth` داخل ملف الصورة نفسها لا بالمُضاعف)، استبدال `lionCrest` و`leafCard` و`oakDoor`/`roofShingles` بأصول فوتوغرافية خفيفة `512–1024` أو مضاعفة تفاصيلها (مع ضغط WebP/KTX2 مستقبلاً)، وتطبيق `macro variation` أقوى قليلاً على `limestone_wall` وتبريد لونها نحو الرملي المعتّق.

---

## 4. تحليل الإضاءة والبيئة

### 4.1 مقارنة الإعدادات الثلاثة (`LightingSystem.ts` و`SkyDome.ts`)

| الإعداد | `sunDir` (نحو الشمس) | شدة الشمس | `hemiLight` | `rimFillLight` | `envIntensity` | `fogDensity` | `exposure` / `contrast` | ملاحظات بصرية |
|---|---|---|---|---|---|---|---|---|
| **Afternoon** (افتراضي) | `(-0.56, 0.64, 0.52)` | **3.85** (دافئة) | 0.50 | 0.24 | 0.78 | 0.0020 | `1.02` / **`1.20`** | يضيء البوابة (`+Z`) والجدار الشرقي (`-X`) ويُظلّل الغربي (`+X`) والشمالي (`-Z`) كما في المرجع. **لكن التباين حاد جداً!** |
| **Noon** | `(-0.30, 0.89, -0.34)` | 2.70 (محايدة) | 0.82 | 0.34 | 1.10 | 0.0028 | `1.02` / `1.08` | الشمس تضيء الشمال والشرق، وتبقى **البوابة الجنوبية (`+Z`) بالكامل في الظل**. |
| **Overcast** | `(-0.42, 0.78, -0.46)` | 1.20 (باردة) | 1.12 | 0.48 | 1.15 | 0.0062 | `1.10` / `1.06` | متوازنة وناعمة، رغم أن التعليق بالكود يسميها `"Overcast dawn"`. |

### 4.2 مشاكل الإضاءة والظلال والـ Post-Processing

1. **شدة الظلال والتباين في `Afternoon` (مؤكد):**
   - `sg.darkness = 0.03` ([LightingSystem.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/lighting/LightingSystem.ts#L83)) يحجب **97% من ضوء الشمس** في المناطق المظللة.
   - مع نسبة `sunLight (3.85)` إلى `hemiLight (0.50)` (`7.7:1`) و`contrast = 1.20` و`albedoColor > 1.0` على القاعدة والعشب، تتجه المناطق المضاءة لاحتراق التدرجات الساطعة (highlight clipping) بينما تفقد الجدران المظللة (الشمالي والغربي) تفاصيلها الدقيقة.
2. **ثبات اتجاه `rimFillLight`:** في [LightingSystem.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/lighting/LightingSystem.ts#L63)، اتجاهه `(-0.45, -0.5, -0.72)` ثابت لا يتغير مع الـ preset، ولا يلقي ظلالاً.
3. **إعدادات `ShadowGenerator`:**
   - **نقطة قوة ممتازة:** استخدام `REFRESHRATE_RENDER_ONCE` ([LightingSystem.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/lighting/LightingSystem.ts#L89)) يخزّن خريطة الظلال الساكنة ويحدّثها فقط عند تغيير الإضاءة أو الجودة — توفير هائل لـ Intel HD 520.
   - `orthoLeft/Right = ±33`, `orthoBottom = -29`, `orthoTop = 35` تغطي الفناء والأبراج بشكل ممتاز.
   - `bias = 0.00075`, `normalBias = 0.04` مناسبان نظرياً، لكن **يحتاجان اختباراً بصرياً** للتأكد من عدم وجود shadow acne أو peter-panning على الممرات الخشبية والدلو.
4. **SkyDome والـ IBL ([SkyDome.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/lighting/SkyDome.ts)):**
   - `RawCubeTexture` بدقة `64×64` غير مفلترة مسبقاً (`PMREM`)، وتكوينها بـ `gammaSpace = true` مع ألوان LDR 8-bit يضعف واقعية انعكاسات الحديد والماء.
   - **تناقض في التعليقات/الكود:** السطر 212 يضبط `coordinatesMode = SPHERICAL_MODE` ثم السطر 255 يغيّره فوراً إلى `EXPLICIT_MODE`. وتعليق السطر 200 يعاكس تعليق السطر 181–182 بخصوص اتجاه المحور V (يحتاج التحقق البصري من أن قبة السماء ليست مقلوبة عمودياً).
5. **المعالجة اللاحقة (Post-Processing):**
   - `TONEMAPPING_ACES` + `ColorCurves` (`globalSaturation: 8`, shadows cool, highlights warm) + `vignetteWeight: 0.72` (قد يكون داكناً قليلاً عند الزوايا) + `bloomEnabled: true` (`threshold: 1.25, weight: 0.08`) + `sharpenEnabled: true` (`edgeAmount: 0.14`) + `fxaaEnabled: true` + `samples: 2/4`.
   - `SSAO2RenderingPipeline` مستورد بالكود لكن **`enableSSAO: false` في جميع مستويات الجودة الثلاثة** ([types.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/engine/types.ts#L40), [#L49](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/engine/types.ts#L49), [#L58](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/engine/types.ts#L58)).

---

## 5. تحليل الأداء (المستهدف: Intel i5-6300U / HD Graphics 520 / 16 GB / 1080p)

> **طبيعة المعالج الرسومي المستهدف:** Intel HD Graphics 520 (Gen 9 GT2، 24 EU، ذاكرة مشتركة مع DDR3/DDR4 ثنائية القناة بعرض نطاق محدود ~25–34 GB/s، حساسة جداً لـ Fill-Rate، وMSAA على HDR، وكثرة Draw Calls، وشفافية Alpha-test/Alpha-blend المتداخلة).

### 5.1 تقدير المضلعات والمشاهد ونداءات الرسم (الإعداد الافتراضي: `medium`)

| النظام | الطريقة | المثلثات (دقيق/تقديري) | Draw Calls / إطار | ملاحظة الأداء |
|---|---|---|---|---|
| **الأرضية والممرات** | شبكات ثابتة + thin instances للطحالب | ~23,000 *(تقديري)* | ~10 | خفيفة جداً. |
| **الجدران والأبراج** | مدموجة حسب الخامة (5–7 meshes) | ~75,000–100,000 *(تقديري)* | ~7 | ممتازة! الظل محسوب مرة واحدة فقط. |
| **البوابة الجنوبية** | مدموجة حسب الخامة | ~25,000–35,000 *(تقديري)* | ~7 | جيدة جداً. |
| **البئر المركزي** | 3 prototypes بـ thin instances + مدموجات | ~21,000–25,000 *(تقديري)* | ~11–12 | جيدة جداً. |
| **العشب** (`density = 0.78`) | 4 prototypes بـ thin instances | **`119,952` *(محسوب دقيق)*** | 4 | **ثقيل في Vertex/Fragment Fill-Rate** بسبب تداخل آلاف الأوراق `twoSidedLighting` عند `1080p`! |
| **البرسيم والأزهار واللبلاب** | thin instances | ~8,000–12,000 *(تقديري)* | 4 | **مشكلة Overdraw** في بطاقات اللبلاب `alphaTest`. |
| **الفراشات** (28 نشطة / 48 مهيأة) | 4 Meshes منفصلة لكل فراشة | ~728 *(محسوب دقيق)* | **~112 *(حرج!)* ** | **~70% من كل نداءات الرسم في المشهد!** (وترتفع إلى ~176 في `High`). |
| **السماء** | Sphere واحد | ~1,500 | 1 | مهمل التكلفة. |
| **الإجمالي التقريبي (`medium`)** | — | **~275,000–315,000 مثلث** | **~155–160 Draw Call** | قابل للتحسين بشكل ضخم جداً! |

*(ملاحظة: أرقام `grassTris` محسوبة حرفياً عبر تشغيل `noise.ts` و`ArenaFloor.ts` بـ `tsx`؛ بقية الأرقام تقديرات تحليلية من حلقات التوليد في الكود ولم تُقَس بعد داخل المتصفح).*

### 5.2 استهلاك الذاكرة (VRAM / System RAM المشتركة)

| البند | الحجم التقريبي (`medium` @ 1080p) | الحجم التقريبي (`high` @ 1080p) |
|---|---|---|
| الخامات الفوتوغرافية المحمّلة (12 ملفاً + mipmaps) | ~44.0 MB | ~44.0 MB |
| الخامات الإجرائية المولّدة + السماء + الفراشات | ~19.5 MB | ~19.5 MB |
| خريطة الظلال (ShadowMap RGBA/Depth) | ~16.0 MB (`2048²`) | ~64.0 MB (`4096²`) |
| أهداف المعالجة اللاحقة HDR `RGBA16F` + MSAA | ~60–75 MB (`2×`) | ~110–130 MB (`4×`) |
| **الإجمالي التقريبي لذاكرة GPU** | **~140–155 MB** | **~240–260 MB** |

### 5.3 نقاط الاختناق الرئيسية على Intel HD 520

1. **MSAA 2×/4× على HDR Pipeline + FXAA + Bloom + Sharpen + `adaptToDeviceRatio: true`** ([createEngine.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/engine/createEngine.ts#L34), [LightingSystem.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/lighting/LightingSystem.ts#L160-L192)): أكبر مستهلك لعرض نطاق الذاكرة وFill-Rate على هذا الكرت. (إضافة لتشغيل `fxaaEnabled` فوق `samples: 2/4` المزدوج!).
2. **نداءات الرسم من الفراشات (`~112` في `medium`, `~176` في `high`)**: استنزاف عالٍ للـ CPU على i5-6300U (ثنائي النواة / 15W) وتبديل حالة GPU.
3. **حجم هندسة العشب وتداخل الشرائط (`twoSidedLighting`)**: `119,952` مثلثاً في `medium` (`152,408` في `high`) مع عدم إعادة بنائه عند التحويل لـ `low`.
4. **تحميل الخامات المتزامن + توليدها على الخيط الرئيسي**: `generateOakWoodMaps` (×2 بدقة `512²`) + `generateMeadowGroundMaps` (`512²`) + `generateRoofShingleMaps` (`512²`) تُنشأ جميعها بشكل متزامن داخل `new MaterialLibrary(scene)` ([MaterialLibrary.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/materials/MaterialLibrary.ts#L57-L67)) مما يبطئ البدء الأولي على i5-6300U.
5. **أخطاء تحميل الخامات لا تُفحص**: خريطة `normal` و`orm` بصيغة PNG كبيرة الحجم (~11 MB)، بدون ضغط KTX2/Basis أو WebP.
6. **شجرة الإطار الحر (Unfrozen static transforms)**: بعض الكائنات مثل `well_contact_ao`, `wall_base_ao_*`, `moss_decal_proto`, `well_water_surface`, `well_pit_bottom`, `well_bwater` لم يُستدعَ عليها `freezeWorldMatrix()`.

### 5.4 توصيات التحسين لتحقيق أفضل جودة/أداء على HD 520

- تحويل `ButterflySystem` إلى **Thin Instances** (Mesh واحد للجسم + Mesh لكل نوع أجنحة أو vertex-shader flap + Mesh واحد للظلال) ← خفض **~112–176 Draw Call إلى ~6–10 فقط**.
- تقليل خصلات العشب في `medium` مع تعويض بصري بأوراق أعرض قليلاً وتوزيع أذكى وتدرج كثافة حسب البعد عن الممرات ← خفض مثلثات العشب ~40–50% دون فراغات واضحة.
- استخدام **MSAA 1× + FXAA فقط** في `low`/`medium` (وتقييد `hardwareScalingLevel` بحيث لا يتجاوز `1.0` على شاشات HiDPI)، وجعل Bloom اختيارياً على `high` فقط، مع تعطيل `sharpen` على `low`.
- تفعيل تحديث كثافة العشب عند استدعاء `setQuality(tier)`.
- إنشاء ملف جودة افتراضي ذكي (أو اقتراح `low`/`medium` بدون MSAA على معالجات Intel HD المكتشفة عبر `UNMASKED_RENDERER_WEBGL`).
- تقليل `createBeveledBoxMesh` على القطع الصغيرة غير القريبة (الروافد الخشبية البعيدة، الدعامات العلوية) من `seg = 4` إلى `seg = 3`.
- نقل توليد الخامات الإجرائية إلى PNGs/WebPs جاهزة أو Web Worker، مع حذف الأصول الميتة.

---

## 6. تحليل البرمجة والاستقرار

### 6.1 فحص TypeScript
- تم تشغيل `.\node_modules\.bin\tsc.exe --noEmit` بنجاح: **صفر أخطاء (`EXIT:0`)**.
- **ملاحظة:** `tsconfig.json` لا يفعّل `strict: true` أو `noUnusedLocals` أو `noUnusedParameters`؛ لذا قد توجد متغيرات غير مستخدمة (مثل `rot: 0` في `ArenaFloor.ts:257`, و`scene` في `CameraController.ts:89` المحفوظة دون استخدام). كما أن `typescript` على الإصدار `^7.0.2` (تأكد من توافق الإضافات/الأدوات عند التطوير).

### 6.2 أخطاء Babylon.js ومخاطر الموارد ودورة الحياة

| المجال | الملاحظة | الموضع | الخطورة |
|---|---|---|---|
| **WebGPU Device Lost** | يوجد معالج لـ `webglcontextlost`/`webglcontextrestored` فقط، لكن **لا يوجد معالج لـ `device.lost` في مسار WebGPU**. | [createEngine.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/engine/createEngine.ts#L31-L42), [#L71-L72](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/engine/createEngine.ts#L71-L72) | متوسطة |
| **تسريب/Dispose في `VegetationSystem`** | `VegetationSystem.dispose()` ينظف `extraMats` و`root.dispose()`، لكن `root.dispose()` في Babylon لا يحذف الهندسة/VertexBuffers المرتبطة بالـ Mesh أحياناً إلا مع `doNotRecurse=false` (الافتراضي آمن)، ويُحذف الكل عند `scene.dispose()`. لكن `buildArena.ts:197-202` **لا ينظف `floor`, `outer`, `walls`, `gate`, `well` صراحةً** (تُنظّف ضمناً عبر `scene.dispose()`). | [buildArena.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/buildArena.ts#L190-L204) | منخفضة |
| **استدعاء `dispose` على خامة مشتركة** | سليم حالياً (`MaterialLibrary.dispose()` يُستدعى مرة واحدة قبل `scene.dispose()`). | [buildArena.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/buildArena.ts#L201-L202) | سليم |
| **تعارض `setQuality` مع العشب** | لا يتم تمرير تغيير الجودة إلى `VegetationSystem`. | [buildArena.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/buildArena.ts#L183-L186) | مؤكدة |
| **إخفاء أخطاء الرندر** | كتلة `try/catch` داخل `runRenderLoop` تطبع **أول خطأ فقط** (`renderErrorLogged = true`) ثم تواصل الرندر بصمت دون إعلام المستخدم. | [buildArena.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/buildArena.ts#L132-L137) | منخفضة |
| **فصل توقف `ready`** | `Promise.race` بحد أقصى `2500ms` قد يُخفي شاشة التحميل قبل اكتمال تحميل صور `public/assets/textures/*.png` على اتصال بطيء فتظهر الجدران مؤقتاً سوداء/رمادية. | [buildArena.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/buildArena.ts#L162-L167) | منخفضة–متوسطة |
| **فشل WebGPU fallback** | إذا فشل `WebGPUEngine` بعد الإنشاء وقبل `initAsync` قد لا يُستدعى `gpuEngine.dispose()` قبل إعادة التعيين إلى `null`. | [createEngine.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/engine/createEngine.ts#L32-L46) | منخفضة |
| **React Lifecycle** | `App.tsx` يعالج `cancelled` بشكل صحيح في `useEffect` (`main.tsx` لا يفعّل `StrictMode`). لكن لا يوجد ErrorBoundary around `<canvas>`. | [App.tsx](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/App.tsx#L24-L65) | منخفضة |
| **فحص `waterNormal` cast** | تحويل نوع غير آمن `as unknown as { uOffset: number; vOffset: number }` بدلاً من التحقق بـ `instanceof Texture`. | [CentralWell.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/CentralWell.ts#L389-L393) | منخفضة |
| **اختبارات وقت التشغيل** | **لم يُشغَّل التطبيق في متصفح فعلي** خلال هذا التدقيق؛ توافق WebGPU الفعلي مع `RawCubeTexture` و`DefaultRenderingPipeline` على Intel HD 520 (تعريفات قديمة) يحتاج اختباراً عملياً. | — | يحتاج اختباراً |

---

## 7. تحليل واجهة المستخدم والتحكم بالكاميرا

### 7.1 الكاميرا ([CameraController.ts](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/camera/CameraController.ts))

- 6 وضعيات مدروسة (`overview`, `gate`, `well`, `walls`, `meadow`, `plan`). حسابات الإحداثيات تؤكد أن وضعيات `overview`, `gate`, `walls` تقع فعلاً داخل حدود الفناء `[-20, +20]` وتؤطّر العناصر المطلوبة.
- الانتقال السلس (0.72 ثانية ease-out) يُلغى فوراً عند سحب الماوس أو العجلة — تجربة استخدام ممتازة.
- **نواقص/مشاكل:**
  - **لا توجد تصادمات (Camera Collisions):** يمكن للمستخدم اختراق الجدران والأبراج والبئر أثناء الدوران أو الزوم.
  - **`upperRadiusLimit = 112`** يسمح بالخروج من الفناء ورؤية الوجوه الخارجية غير المزخرفة وقاعدة الأساس العائمة (مقبول فقط في `plan`).
  - استخدام `canvas` للتحكم بدون `tabIndex` يمنع إمكانية التنقل بالكيبورد وتفعيل نمط `canvas:focus-visible`.

### 7.2 HUD ([ArenaHUD.tsx](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/components/ArenaHUD.tsx))

- تصميم أنيق، خفيف، متوافق مع `prefers-reduced-motion`، وأزرار واضحة بـ `aria-label` و`aria-expanded`.
- **نواقص:**
  - واجهة `ArenaStats` (FPS، عدد المثلثات، Meshes، الفراشات) جاهزة بالكامل في `buildArena.ts` لكن **لا تُمرّر من `App.tsx` ولا تُعرض في HUD** (حتى كخيار مطور داخل قائمة `Environment`).
  - لا توجد اختصارات لوحة مفاتيح (`1–6` للوضعيات، `R` لإعادة الضبط، `Esc` لإغلاق القائمة).
  - لا يوجد زر إخفاء/إظهار الواجهة للتصوير، ولا خيار التحكم في **الضباب أو شدة الرياح/الفراشات**.
  - `backdrop-blur-md` على اللوحات قد يضيف حملاً بسيطاً إضافياً للـ compositing على HD 520.
  - تحميل خطوط Google Fonts خارجي في `index.html` (يعمل fallback محلي إن غاب الإنترنت).

---

## 8. تصنيف النواقص للوصول إلى بيئة Medieval احترافية وواقعية

### أ) مشاكل مؤكدة (بأدلة مباشرة من الكود/الأصول)
1. إغلاق قاع البئر وحجب الماء عند `y = -0.22` م بسبب `castle_foundation_bed` ([OuterLandscape.ts:18-23](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/OuterLandscape.ts#L18-L23)).
2. إغلاق دلو البئر العلوي (أسطوانة مصمتة تخفي الماء عند `y = 0.13` م) ([CentralWell.ts:343-350](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/CentralWell.ts#L343-L350)).
3. دفن جميع أبواب الأبراج الركنية (`twr_gdoor`, `twr_wdoor`) ومزاغلها (`twr_slit_*`) داخل الجدران الساترة الأربعة، وغياب درجات الصعود للممر العلوي ([StoneWalls.ts:347-352, 417-433](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/architecture/StoneWalls.ts#L417-L433)).
4. تشوه `contactAo`: دائرة البئر تغطي فتحة البئر، وشرائط الجدران تمطّ تدرجاً دائرياً فتتلاشى بالزوايا ([ArenaFloor.ts:250-268](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/ArenaFloor.ts#L250-L268)).
5. بطاقات اللبلاب طافية على بُعد `0.36–0.46` م من وجه الجدران ([VegetationSystem.ts:497-513](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/vegetation/VegetationSystem.ts#L497-L513)).
6. `setQuality` لا يحدّث كثافة العشب ([buildArena.ts:183-186](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/arena/buildArena.ts#L183-L186)).
7. كسر حفظ الطاقة (`albedoColor > 1.0`) في `ashlarLowerWall`, `grassBlade`, `cobblePath` وألوان رؤوس العشب حتى `1.32`.
8. الفراشات تخترق البئر أثناء الطيران، وإزاحة ظلها ثابتة بغض النظر عن اتجاه الشمس ([ButterflySystem.ts:270, 462](file:///C:/Users/KILAL/Desktop/Iron-Lion-Arena/src/vegetation/ButterflySystem.ts#L462)).
9. وجود ~5.3 MB صور ميتة (4.3 MB في `src/assets/images/` تُنسخ لـ `dist/` + 1.0 MB في `public/assets/aistudio/`)، وملفات كود ميتة وحزم npm غير مستخدمة.

### ب) مشاكل محتملة تحتاج اختباراً عملياً في المتصفح
1. تلوين التجوية بالرؤوس (`applyStoneWeatheringVertexColors`) على البوابة الجنوبية بعد `merged.setParent(root)` (احتمال إزاحة `z = -20` م).
2. اتجاه خريطة `SkyDome` عمودياً (بسبب تناقض تعليقي السطر 181 و200 في `SkyDome.ts`).
3. وجود Shadow Acne أو Peter-Panning على الممرات الخشبية والدلو بإعدادات `bias: 0.00075, normalBias: 0.04`.
4. استقرار WebGPU وتوافقه الفعلي مع `RawCubeTexture` و`DefaultRenderingPipeline` على تعريفات Intel HD Graphics 520.
5. معدل الإطارات الفعلي (FPS) واستهلاك الذاكرة عند `1920×1080` في الأوضاع الثلاثة.
6. احتمال بقاء `albedo` سوداء لحظياً إذا انتهت مهلة `2500ms` قبل اكتمال تحميل خرائط PNG.

### ج) تحسينات بصرية
1. ترقية شعار الأسد الحديدي (`gate_lion_shield`) من صندوق مسطح برسم Canvas 2D إلى درع مشكّل بخامة حجر منحوت واقعية (على الوجه الأمامي فقط).
2. استبدال/ترقية خامات الخشب (`oakDoor`, `oakTimber`, `roofShingles`) والحديد (`forgedIron`) والحبل (`hempRope`) بخامات عالية التفاصيل غير `sin()`-ية.
3. تقوية تباين `limestone_trim` (AO + Roughness)، ومواءمة درجة لون `limestone_wall` لتقترب من الرمادي الرملي المعتّق في المرجع.
4. تحسين واقعية العشب بإضافة تدرج/نسيج أوراق بسيط وشفافية ضوئية خفيفة أو تمايل Vertex Shader، وإضافة سيقان/طبقات متداخلة للبلاب.
5. إضافة تفاصيل محيطية بسيطة مقصودة (براميل، صناديق، سلاح/درع، مشاعل جدارية مطفأة أو مشتعلة بخفوت، أحجار متناثرة، أعشاب عند شقوق الجدران، سلالم خشبية للوصول إلى الممرات الدفاعية).
6. استبدال `RawCubeTexture` `64×64` بملف `.env` prefiltered خفيف (أو PMREM HDR) لرفع واقعية انعكاسات الحديد والماء.
7. موازنة إضاءة `Afternoon` (خفض `darkness` أو زيادة تعبئة السماء + تقليل `contrast` من `1.20` إلى `1.08–1.12`) وتعديل `Noon` لإظهار البوابة الجنوبية أفضل.
8. فتح المزاغل في الشرفات (`ms_*`) فعلياً أو تغويصها بظلال وإطارات حجرية بدل الصناديق البارزة.

### د) تحسينات أداء
1. تحويل الفراشات من 192 Mesh منفصل إلى Thin Instances (خفض Draw Calls بنحو ~100–165 نداءً).
2. إيقاف MSAA المضاعف مع FXAA في `low`/`medium`، وضبط سقف `adaptToDeviceRatio` عند `1.0` على الشاشات عالية الكثافة.
3. إعادة معايرة كثافة العشب في `medium`/`low` (دون فقدان الامتلاء البصري) وربطها بـ `setQuality`.
4. تجميد المصفوفات العالمية (`freezeWorldMatrix`) للعناصر الساكنة المتبقية.
5. ضغط خامات PNG الكبيرة (`normal`/`orm` ~11 MB) أو تحويلها لتنسيقات أصغر/أسرع تحميلاً.

### هـ) تحسينات تقنية
1. تفعيل `strict: true` تدريجياً في `tsconfig.json` وتنظيف الاستيرادات والأكواد الميتة (بما فيها توحيد الدمج عبر `mergeStatic.ts`).
2. إضافة معالج `device.lost` في `createEngine.ts` لمسار WebGPU و`gpuEngine.dispose()` عند فشل `initAsync`.
3. عرض مؤشر FPS وإحصاءات اختياري داخل HUD بالاعتماد على `onStats` الموجود فعلياً.
4. إضافة تصادمات أو قيود أذكى للكاميرا، واختصارات لوحة مفاتيح، وتمرير `tabIndex` للـ canvas.

---

## 9. خطة التطوير المرتبة حسب الأولوية

> تحافظ الخطة على **تصميم الحلبة الحالي (40×40 م، 4 جدران، 4 أبراج، البوابة الجنوبية، البئر المركزي)** وتُعطي الأولوية للتحسينات عالية الأثر ومنخفضة التكلفة على Intel HD 520.

### المرحلة 1: إصلاح المشاكل المؤكدة
- **الملفات المعنية:** `OuterLandscape.ts`, `CentralWell.ts`, `StoneWalls.ts`, `ArenaFloor.ts`, `VegetationSystem.ts`, `buildArena.ts`, `ButterflySystem.ts`.
- **المشكلة الحالية:** انسداد قاع البئر، إغلاق دلو البئر، دفن أبواب ومزاغل الأبراج الأربعة وغياب درجاتها، تشوّه `contactAo`، طفو اللبلاب 36–46 سم عن الجدران، ثبات كثافة العشب عند تغيير الجودة، واختراق الفراشات للبئر.
- **التعديل المقترح:**
  1. تعديل `castle_foundation_bed` ليكون 4 شرائط/إطاراً محيطاً أو ثقب وسطه فوق البئر (أو خفضه لما دون `y = -4.5` م).
  2. بناء دلو البئر كـ `Tube`/`Lathe` مجوف (أو `CreateCylinder` مع `cap: Mesh.CAP_START` وسماكة داخلية) لإظهار الماء.
  3. إزاحة أبواب ومزاغل الأبراج الأربعة للخارج نحو الجزء المرئي داخل الفناء (بجوار تقاطع الجدار لا داخله) وإضافة 3 درجات حجرية/خشبية تربط الممر بالباب العلوي.
  4. استبدال نسيج شرائط `wall_base_ao` بتدرج خطي رأسي (بدل دائري)، وتحويل `well_contact_ao` إلى حلقة مجوفة حول `r = 1.4–2.4` م.
  5. تقريب بطاقات اللبلاب إلى `0.04–0.12` م من وجه الجدار (مع تجاوز القاعدة البارزة فقط) وتنويع زواياها.
  6. إضافة دالة `setDensity()` أو إعادة توليد خفيفة لـ `VegetationSystem` عند تغيير الجودة.
  7. إضافة دفع تنافري بسيط حول `r < 2.2` م للفراشات في `update()` وربط إزاحة الظل بـ `sunDir`.
- **النتيجة المتوقعة:** إزالة كل العيوب الهندسية والبصرية الظاهرة وتطابق أعلى مع المرجع.
- **تأثير الأداء:** محايد إلى إيجابي طفيف.
- **الصعوبة:** متوسطة.
- **المخاطر والاعتماديات:** عند تحريك أبواب الأبراج يجب التحقق من عدم تداخلها مع `twr_quoin` أو الدعائم أو `wdeck`.

### المرحلة 2: تحسين الخامات
- **الملفات المعنية:** `MaterialLibrary.ts`, `public/assets/textures/*`, `textureGenerator.ts`, `src/assets/images/*` (تنظيف).
- **المشكلة الحالية:** كسر حفظ الطاقة (`albedoColor > 1.0`)، تسطح `limestone_trim`، اصفرار `limestone_wall` مقارنة بالمرجع، بدائية `oakDoor`/`oakTimber`/`roofShingles`/`forgedIron`/`hempRope`/`lionCrest`.
- **التعديل المقترح:** موازنة `albedoColor ≤ 1.0` وتصحيح إضاءة `limestone_plinth` في الصورة نفسها؛ تعميق AO وRoughness في `limestone_trim` وتبريد `limestone_wall` قليلاً؛ استبدال `oakDoor`, `oakTimber`, `roofShingles`, `forgedIron` بخامات PBR فوتوغرافية `512×512` (أو تحسين المولدات)؛ رفع جودة `limestone_wall` لتقليل التكرار المرئي عبر `macro` vertex weathering.
- **النتيجة المتوقعة:** مظهر حجري وخشبي ومعدني طبيعي متناغم دون لمعان أو سطوع مصطنع.
- **تأثير الأداء:** محايد (بل أخف عند ضغط الخامات وحذف 5.3 MB ميتة).
- **الصعوبة:** متوسطة.
- **المخاطر والاعتماديات:** التأكد من مطابقة قنوات `R=AO, G=Rough, B=Metal` و`OpenGL normal` لأي خامة جديدة.

### المرحلة 3: تحسين واقعية الأحجار والهندسة
- **الملفات المعنية:** `StoneWalls.ts`, `SouthGate.ts`, `beveledGeometry.ts`, `ArenaFloor.ts`.
- **المشكلة الحالية:** المزاغل في الشرفات بارزة سطحياً بدل كونها غائرة، ودرع الأسد صندوق بسيط، وبعض الزوايا تفتقر لتنوع طبيعي.
- **التعديل المقترح:** تحسين مظهر المزاغل (إطار حجري غائر)، إضافة تفاوت طفيف جداً في حجم/لون أغطية الشرفات والحجارة البارزة، وتشكيل `gate_lion_shield` كدرع قوطي منحوت (Face + beveled shield border)، وإضافة بعض الحجارة المنفصلة/الأنقاض الصغيرة (`thin instances`) عند قواعد الجدران.
- **النتيجة المتوقعة:** عمق معماري وظلال دقيقة تكسر الإحساس بـ "الهندسة الحاسوبية النظيفة".
- **تأثير الأداء:** زيادة طفيفة جداً (< 5,000 مثلث عبر thin instances).
- **الصعوبة:** متوسطة.
- **المخاطر والاعتماديات:** الحفاظ على `ARENA_DIM` وعدم إضافة شقوق أو فجوات بين الجدران.

### المرحلة 4: تحسين العشب والنباتات
- **الملفات المعنية:** `VegetationSystem.ts`, `MaterialLibrary.ts`, `textureGenerator.ts`.
- **المشكلة الحالية:** العشب يفتقر للنسيج/الشفافية ويثقل الأداء (120k مثلث في `medium`)؛ الأزهار مسطحة؛ اللبلاب كبطاقات وحيدة الاتجاه.
- **التعديل المقترح:** تحسين توزيع الكثافة (أكثف حول الممرات والكاميرا `meadow` وأخف في الأطراف المخفية)، خفض مثلثات الخصلة (ورقة بشريحتين أو قطاع واحد مقوّس + نسيج خفيف للورقة)، تنويع زوايا وألوان اللبلاب وإضافة سيقان/طبقات متقاطعة تملأ الحجم.
- **النتيجة المتوقعة:** عشب ونباتات أكثر طبيعية مع خفض استهلاك GPU بنحو 35–45%.
- **تأثير الأداء:** **تحسين واضح جداً** على HD 520.
- **الصعوبة:** متوسطة.
- **المخاطر والاعتماديات:** التأكد من عدم ظهور الأرضية عارية عند تقليل الكثافة.

### المرحلة 5: تحسين الإضاءة والظلال
- **الملفات المعنية:** `LightingSystem.ts`, `SkyDome.ts`, `types.ts`.
- **المشكلة الحالية:** تباين حاد في `Afternoon` (`darkness: 0.03`, `sun: 3.85`, `contrast: 1.20`)، `Noon` تُظلم البوابة الجنوبية، و`RawCubeTexture` `64×64` غير مفلترة مسبقاً.
- **التعديل المقترح:** رفع `sg.darkness` إلى `0.15–0.22` (أو رفع `hemiLight` إلى `0.72` وخفض `sunLight` إلى `3.0–3.2`) وتخفيف `contrast` إلى `1.08–1.12` و`vignetteWeight` إلى `0.45–0.55`؛ تدوير شمس `Noon` قليلاً لإضاءة البوابة؛ تحديث اتجاه `rimFillLight` مع كل Preset؛ استخدام بيئة `.env` prefiltered خفيفة (`128px–256px`) لتحسين انعكاسات الحديد والماء.
- **النتيجة المتوقعة:** توازن سينمائي طبيعي يحفظ تفاصيل الظل والضوء معاً.
- **تأثير الأداء:** محايد (ملف `.env` يقلل الحساب عند البدء ويزيد واقعية IBL مجاناً).
- **الصعوبة:** منخفضة–متوسطة.
- **المخاطر والاعتماديات:** إعادة معايرة `exposure` بعد تصحيح `albedoColor` في المرحلة 2.

### المرحلة 6: تحسين تفاصيل البوابة والبئر والخشب والمعادن
- **الملفات المعنية:** `SouthGate.ts`, `CentralWell.ts`, `StoneWalls.ts`.
- **المشكلة الحالية:** الفوانيس خالية من الزجاج/المصدر الضوئي، ألواح مثلثات سقف البئر تستخدم خامة الباب، الحبل والكرنك يبدوان بسيطين عن قرب، ولا توجد أدوات/سلالم توصل للممرات الخشبية.
- **التعديل المقترح:** إضافة قلب زجاجي خافت/عتيق لفوانيس البوابة، تصحيح خامة `well_gable` إلى ألواح خشبية مناسبة، إضافة تفاصيل ربط/مسامير وإصلاح مظهر الحبل، وإضافة سلالم/دعائم خشبية أو عناصر قروسطية خفيفة (براميل، دلاء احتياطية، عربة أو صناديق عبر thin instances).
- **النتيجة المتوقعة:** غنى بصري يجذب العين في لقطتي `gate` و`well`.
- **تأثير الأداء:** منخفض جداً.
- **الصعوبة:** متوسطة.
- **المخاطر والاعتماديات:** تنسيق الموقع مع `getPathMask` و`meadowMask` حتى لا يخرج العشب من خلال الصناديق/البراميل.

### المرحلة 7: تحسين الأداء (مخصص لـ Intel HD 520 @ 1080p)
- **الملفات المعنية:** `ButterflySystem.ts`, `LightingSystem.ts`, `createEngine.ts`, `types.ts`, `vite.config.ts`, `package.json`.
- **المشكلة الحالية:** ~112–176 Draw Calls من الفراشات، MSAA+FXAA+Bloom+Sharpen+HDR الثقيلة، غياب `device.lost` لـ WebGPU، وبقاء ملفات ميتة.
- **التعديل المقترح:**
  1. إعادة بناء `ButterflySystem` بـ **Thin Instances** (~6–10 Draw Calls فقط).
  2. ضبط `QUALITY_PROFILES`: `low` (`msaa:1`, `fxaa:true`, `bloom:false`, `sharpen:false`, `scaling:1.25`), `medium` (`msaa:1`, `fxaa:true`, `bloom:false` أو اختياري، `sharpen:true خفيف`, `scaling:1.0`), `high` (`msaa:2`, `bloom:true`, `shadow:2048/4096`).
  3. تجميد مصفوفات كل Meshes الثابتة المتبقية.
  4. تنظيف الكود والأصول الميتة (`mergeStatic.ts` أو تفعيله، `textureWorker.ts`, `texturePixelGenerators.ts`, `src/assets/images/`, الحزم غير المستخدمة).
  5. إضافة `device.lost` لـ WebGPU.
- **النتيجة المتوقعة:** مضاعفة محتملة في سلاسة الأداء على Intel HD Graphics 520 دون التضحية بالجودة المرئية.
- **تأثير الأداء:** **إيجابي جداً (أعلى عائد تقني في المشروع)**.
- **الصعوبة:** متوسطة.
- **المخاطر والاعتماديات:** التأكد من استمرار حركة الأجنحة (أو عبر shader/matrix per wing) عند التحويل لـ thin instances.

### المرحلة 8: اللمسات النهائية
- **الملفات المعنية:** `CameraController.ts`, `ArenaHUD.tsx`, `App.tsx`, `index.html`, `tsconfig.json`.
- **المشكلة الحالية:** غياب عداد FPS الاختياري، اختصارات الكيبورد، `tabIndex` للـ canvas، وقيود تصادم الكاميرا.
- **التعديل المقترح:** إضافة خيار عرض إحصاءات (`FPS / Draw Calls / Triangles`) داخل قائمة `Environment`، اختصارات (`1–6`, `R`, `Esc`)، منع الكاميرا من اختراق الجدران/الأرض، تفعيل `strict: true` تدريجياً، وإجراء جولة اختبار حقيقية على Intel HD 520 @ 1080p في WebGPU وWebGL2.
- **النتيجة المتوقعة:** تجربة مستقرة، قابلة للقياس، وجاهزة للاستخدام أو إضافة أنظمة لعب/قتال فوقها.
- **تأثير الأداء:** مهمل.
- **الصعوبة:** منخفضة.
- **المخاطر والاعتماديات:** تعتمد على إتمام المراحل السابقة للقياس الدقيق.

---

## DEVELOPMENT BASELINE

> هذا القسم مصمم ليكون مرجعاً فورياً لأي مساعد ذكاء اصطناعي يتابع تطوير المشروع دون الحاجة لإعادة تحليله من الصفر.

- **التقنيات الفعلية:** Babylon.js `^9.40.0` (`@babylonjs/core`), React `^19.0.1`, Vite `^8.3.0`, Tailwind CSS `^4.3.3`, TypeScript `^7.0.2` (تستخدم `tsc.exe` على Windows إذا كانت ExecutionPolicy تحجب `.ps1`).
- **فحص الأنواع الحالي:** `tsc.exe --noEmit` ينجح بدون أخطاء (`EXIT:0`). ملاحظة: `strict: true` غير مفعّل في `tsconfig.json`.
- **نظام الإحداثيات (Left-Handed):** `+Y` أعلى، `+X` شرق، `-X` غرب، `+Z` شمال، `-Z` جنوب (البوابة الرئيسية).
- **الأبعاد الثابتة (`src/arena/dimensions.ts`):**
  - الفناء الداخلي: `40 × 40` م (`x, z ∈ [-20, +20]`).
  - الجدران: سُمك `2.5` م، قاعدة الشرفات `13.55` م، قمة الشرفات `15.0` م، الممر الخشبي `11.45` م.
  - الأبراج الركنية: `6.8 × 6.8` م عند `(±20.85, 0, ±20.85)`، ارتفاع `18.0` م (قمة الشرفات `19.35` م).
  - البوابة الجنوبية: `z = -20` م، فتحة `5.4` م، قمة القوس `6.85` م، عرض الكتلة `10.6` م، بروز للداخل `1.65` م، قمة الشرفات `17.2` م.
  - البئر المركزي: `(0, 0, 0)`، ساحة دائرية `r = 4.35` م، خارجي `1.52` م، داخلي `1.06` م، ارتفاع الطوق `1.08` م، العمق المقصود `-4.4` م، الماء `-2.2` م.
- **قنوات PBR للخامات النشطة (`public/assets/textures/`):** `R = Ambient Occlusion`, `G = Roughness`, `B = Metallic` (`useRoughnessFromMetallicTextureAlpha = false`). خرائط Normal بتنسيق OpenGL (+Y للأعلى). الصور المولدة بـ `RawTexture` تستخدم `invertY = false`، والمحمّلة عبر URL تستخدم `invertY = true`.
- **قاعدة الحفظ قبل التعديل:** لا تعدّل `ARENA_DIM` أو تحذف أي عنصر معماري دون طلب صريح. حافظ على دعم WebGPU مع fallback تلقائي لـ WebGL2/WebGL، ولا تضف تبعيات ثقيلة أو shaders لا تعمل على WGSL وGLSL معاً.
- **القيود الهندسية الحرجة التي يجب معالجتها أولاً:**
  1. `OuterLandscape.ts:18-23` يسدّ البئر عند `y = -0.22` م.
  2. `CentralWell.ts:343-350` دلو البئر أسطوانة مصمتة تخفي الماء.
  3. `StoneWalls.ts:417-433` أبواب ومزاغل الأبراج الأربعة مدفونة داخل `east_wall` و`west_wall` / `north_wall` و`south_wall`.
  4. `ArenaFloor.ts:250-268` خلل `contactAo` على البئر والجدران.
  5. `VegetationSystem.ts:497-513` اللبلاب طافٍ `0.36–0.46` م عن الجدران.
  6. `buildArena.ts:183-186` `setQuality` لا يحدّث كثافة العشب.
- **ميزانية الأداء المستهدفة (Intel i5-6300U / HD 520 @ 1080p):**
  - الأفضل إبقاء Draw Calls `< 60` (الحالي ~155–160 بسبب الفراشات وحدها ~112).
  - إبقاء مثلثات العشب `< 65,000` في الوضع الافتراضي (الحالي `119,952` محسوب بدقة في `medium`).
  - تجنّب الجمع بين `MSAA > 1` و`FXAA` و`HDR Bloom` في `low`/`medium`.
  - الإبقاء على `ShadowGenerator.REFRESHRATE_RENDER_ONCE` للظلال الساكنة.
- **ما لم يُختبر عملياً بعد:** تشغيل المتصفح الحي (FPS الفعلي، توافق WebGPU على HD 520، مظهر `SouthGate` AO بعد `setParent`، اتجاه V في `SkyDome`، ومشاكل `bias`/`normalBias` على الممرات الخشبية). يجب إجراء فحص تشغيل حقيقي بعد المرحلة 1 وقبل موازنة الإضاءة النهائية.
- **أول مهمة موصى بها للمساعد التالي:** تنفيذ **المرحلة 1 (إصلاح المشاكل الهندسية المؤكدة)** متبوعة بـ **تحويل `ButterflySystem` إلى Thin Instances** وتعديل `QUALITY_PROFILES`، ثم اختبار المشهد فعلياً في المتصفح والتقاط لقطات من جميع الوضعيات الست قبل الشروع في تحسين الخامات والإضاءة.
