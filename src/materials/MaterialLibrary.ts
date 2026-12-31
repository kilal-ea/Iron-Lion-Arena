import { Color3, PBRMaterial, Texture, type BaseTexture, type Scene } from '@babylonjs/core';
import {
  generateContactAoTexture,
  generateForgedIronMaps,
  generateGrassBladeMaps,
  generateLeafCardTexture,
  generateLionCrestTexture,
  generateMeadowGroundMaps,
  generateMossDecalTexture,
  generateOakWoodMaps,
  generateRoofShingleMaps,
  generateRopeMaps,
  generateWaterRippleNormal,
} from './textureGenerator';

interface MaterialMapSet {
  albedo: Texture;
  normal: Texture;
  orm: Texture;
}

export class MaterialLibrary {
  public readonly ashlarWall: PBRMaterial;
  public readonly ashlarLowerWall: PBRMaterial;
  public readonly carvedTrim: PBRMaterial;
  public readonly darkRecessStone: PBRMaterial;
  public readonly wellStone: PBRMaterial;
  public readonly cobblePath: PBRMaterial;
  public readonly meadowGround: PBRMaterial;
  public readonly flagstoneSlab: PBRMaterial;
  public readonly oakDoor: PBRMaterial;
  public readonly oakTimber: PBRMaterial;
  public readonly roofShingles: PBRMaterial;
  public readonly forgedIron: PBRMaterial;
  public readonly lionCrest: PBRMaterial;
  public readonly hempRope: PBRMaterial;
  public readonly mossDecal: PBRMaterial;
  public readonly grassBlade: PBRMaterial;
  public readonly leafCard: PBRMaterial;
  public readonly wellWater: PBRMaterial;
  public readonly contactAo: PBRMaterial;
  public readonly waterNormal: BaseTexture;
  public readonly ready: Promise<void>;

  private readonly mapSets: MaterialMapSet[] = [];
  private readonly extraTextures: BaseTexture[] = [];
  private readonly materials: PBRMaterial[] = [];
  private readonly loadPromises: Promise<void>[] = [];

  constructor(scene: Scene) {
    // Load high-resolution seamless photographic PBR stone & cobble texture sets
    // (eliminates expensive runtime 1024px procedural noise generation at startup)
    const wallMaps = this.loadPbrAsset(scene, '/assets/textures/limestone_wall', 'jpg');
    const plinthMaps = this.loadPbrAsset(scene, '/assets/textures/limestone_plinth', 'jpg');
    const trimMaps = this.loadPbrAsset(scene, '/assets/textures/limestone_trim', 'jpg');
    const cobbleMaps = this.loadPbrAsset(scene, '/assets/textures/cobble_path', 'jpg');

    const meadowMaps = generateMeadowGroundMaps(scene, 512);
    const oakMaps = generateOakWoodMaps(scene, 512, 6, 'door');
    const timberMaps = generateOakWoodMaps(scene, 512, 4, 'timber');
    const shingleMaps = generateRoofShingleMaps(scene, 512);
    const ironMaps = generateForgedIronMaps(scene, 256);
    const ropeMaps = generateRopeMaps(scene, 256);
    const grassMaps = generateGrassBladeMaps(scene, 128);
    const mossTex = generateMossDecalTexture(scene, 128);
    this.waterNormal = generateWaterRippleNormal(scene, 128);
    const aoDecalTex = generateContactAoTexture(scene, 128);
    const leaf = generateLeafCardTexture(scene, 256);
    const crest = generateLionCrestTexture(scene, 256);

    this.mapSets.push(
      wallMaps,
      plinthMaps,
      trimMaps,
      cobbleMaps,
      meadowMaps,
      oakMaps,
      timberMaps,
      shingleMaps,
      ironMaps,
      ropeMaps,
      grassMaps,
    );
    this.extraTextures.push(
      mossTex,
      this.waterNormal,
      aoDecalTex,
      leaf.albedo,
      leaf.bump,
      crest.albedo,
      crest.bump,
    );

    // Weathered sandy-taupe Cotswold limestone rubble-ashlar curtain walls, towers & gatehouse.
    // limestone_wall_* is 1024x512 (2:1): vScale=2.0 keeps exact photographic block proportions
    // (~6.4m wide x 3.2m tall per unique band, ~32cm average stone course height).
    this.ashlarWall = this.makePbr(scene, 'mat_ashlar_wall', wallMaps, 1.0, 2.0, 1.08, 0.9);
    this.ashlarWall.albedoColor = new Color3(0.92, 0.93, 0.94);
    this.ashlarWall.environmentIntensity = 0.72;

    // Damp weathered lower plinth & foundation stone with subtle mossy mortar crevices.
    // Lifted gently into weathered grey-buff so it grounds the curtain walls naturally.
    this.ashlarLowerWall = this.makePbr(scene, 'mat_ashlar_plinth', plinthMaps, 1.0, 1.0, 1.0, 0.85);
    this.ashlarLowerWall.albedoColor = new Color3(1.38, 1.35, 1.24);
    this.ashlarLowerWall.environmentIntensity = 0.7;

    // Fine-grained dressed buff limestone for merlon copings, buttress caps, archivolts, quoins & corbels
    this.carvedTrim = this.makePbr(scene, 'mat_carved_trim', trimMaps, 1.0, 1.0, 0.84, 0.85);
    this.carvedTrim.albedoColor = new Color3(0.91, 0.89, 0.84);
    this.carvedTrim.environmentIntensity = 0.72;

    // Recessed dark stone behind arrow slits, windows & well shaft (reuses loaded plinth maps!)
    this.darkRecessStone = this.makePbr(scene, 'mat_recess_stone', plinthMaps, 1.2, 1.2, 0.85, 0.96);
    this.darkRecessStone.albedoColor = new Color3(0.28, 0.26, 0.24);
    this.darkRecessStone.environmentIntensity = 0.34;

    // Individual carved wedge stone blocks for the central well curb (aged limestone + per-instance tinting)
    this.wellStone = this.makePbr(scene, 'mat_well_stone', trimMaps, 1.35, 1.35, 1.22, 0.92);
    this.wellStone.albedoColor = new Color3(0.68, 0.66, 0.6);
    this.wellStone.environmentIntensity = 0.66;

    // Continuous weathered cobblestone paths & circular well plaza
    this.cobblePath = this.makePbr(scene, 'mat_cobble_path', cobbleMaps, 1.0, 1.0, 1.12, 0.9);
    this.cobblePath.albedoColor = new Color3(1.04, 1.0, 0.94);
    this.cobblePath.environmentIntensity = 0.74;

    // Natural courtyard meadow soil/turf base beneath 3D grass blades
    this.meadowGround = this.makePbr(scene, 'mat_meadow_ground', meadowMaps, 9.0, 9.0, 1.05, 0.9);
    this.meadowGround.albedoColor = new Color3(0.94, 0.96, 0.86);
    this.meadowGround.environmentIntensity = 0.68;

    // Weathered limestone stepping slabs & curb blocks
    this.flagstoneSlab = this.makePbr(scene, 'mat_flagstone', trimMaps, 0.75, 0.75, 0.88, 0.86);
    this.flagstoneSlab.albedoColor = new Color3(0.88, 0.85, 0.77);
    this.flagstoneSlab.environmentIntensity = 0.72;

    // Aged oak double doors, tower doors & well stave bucket
    this.oakDoor = this.makePbr(scene, 'mat_oak_door', oakMaps, 1.0, 1.0, 1.32, 0.96);
    this.oakDoor.albedoColor = new Color3(0.95, 0.9, 0.84);
    this.oakDoor.environmentIntensity = 0.68;

    // Heavy structural sun-bleached oak timbers (wall-walk deck, rails, knee brackets & well frame)
    this.oakTimber = this.makePbr(scene, 'mat_oak_timber', timberMaps, 1.0, 1.0, 1.36, 0.94);
    this.oakTimber.albedoColor = new Color3(0.94, 0.89, 0.82);
    this.oakTimber.environmentIntensity = 0.68;

    // Hand-riven weathered oak/cedar well pavilion roof shakes
    this.roofShingles = this.makePbr(scene, 'mat_roof_shingles', shingleMaps, 2.0, 1.5, 1.38, 0.96);
    this.roofShingles.albedoColor = new Color3(0.94, 0.9, 0.84);
    this.roofShingles.environmentIntensity = 0.7;

    // Hammered forged wrought iron
    this.forgedIron = this.makePbr(scene, 'mat_forged_iron', ironMaps, 1.2, 1.2, 1.0, 0.85);
    this.forgedIron.albedoColor = new Color3(0.92, 0.94, 0.96);
    this.forgedIron.environmentIntensity = 1.15;

    // Sculpted Iron Lion rampant shield escutcheon
    this.lionCrest = new PBRMaterial('mat_lion_crest', scene);
    this.lionCrest.albedoTexture = crest.albedo;
    this.lionCrest.bumpTexture = crest.bump;
    this.lionCrest.bumpTexture.level = 1.25;
    this.lionCrest.metallic = 0;
    this.lionCrest.roughness = 0.82;
    this.lionCrest.environmentIntensity = 0.95;
    this.materials.push(this.lionCrest);

    // Hemp rope
    this.hempRope = this.makePbr(scene, 'mat_hemp_rope', ropeMaps, 1.0, 5.0, 1.1, 0.88);
    this.hempRope.albedoColor = new Color3(0.98, 0.94, 0.86);

    // Feathered moss stain decal
    this.mossDecal = new PBRMaterial('mat_moss_decal', scene);
    this.mossDecal.albedoTexture = mossTex;
    this.mossDecal.useAlphaFromAlbedoTexture = true;
    this.mossDecal.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    this.mossDecal.metallic = 0;
    this.mossDecal.roughness = 0.94;
    this.mossDecal.zOffset = -2;
    this.mossDecal.environmentIntensity = 0.8;
    this.materials.push(this.mossDecal);

    // Natural European meadow grass blades with opaque fiber veins & subtle midrib normal map
    // (strictly energy-conserving albedoColor <= 1.0, zero alpha overdraw!)
    this.grassBlade = this.makePbr(scene, 'mat_grass_blade', grassMaps, 1.0, 1.0, 0.78, 0.75);
    this.grassBlade.albedoColor = new Color3(0.92, 0.94, 0.86);
    this.grassBlade.backFaceCulling = false;
    this.grassBlade.twoSidedLighting = true;
    this.grassBlade.environmentIntensity = 0.88;

    // Alpha-cutout normal-mapped climbing ivy & corner shrub cards
    this.leafCard = new PBRMaterial('mat_leaf_card', scene);
    this.leafCard.albedoTexture = leaf.albedo;
    this.leafCard.bumpTexture = leaf.bump;
    this.leafCard.bumpTexture.level = 1.15;
    this.leafCard.useAlphaFromAlbedoTexture = true;
    this.leafCard.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
    this.leafCard.alphaCutOff = 0.42;
    this.leafCard.metallic = 0;
    this.leafCard.roughness = 0.68;
    this.leafCard.backFaceCulling = false;
    this.leafCard.twoSidedLighting = true;
    this.leafCard.environmentIntensity = 0.85;
    this.materials.push(this.leafCard);

    // Clear deep spring well water tuned for readability inside the shadowed stone shaft
    // without extra RTT reflections, lights, or heavy post-processing (Intel HD 520 friendly).
    this.wellWater = new PBRMaterial('mat_well_water', scene);
    this.wellWater.albedoColor = new Color3(0.09, 0.25, 0.3);
    this.wellWater.metallic = 0.16;
    this.wellWater.roughness = 0.07;
    this.wellWater.indexOfRefraction = 1.333;
    this.wellWater.alpha = 0.88;
    this.wellWater.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    this.wellWater.clearCoat.isEnabled = true;
    this.wellWater.clearCoat.intensity = 0.9;
    this.wellWater.clearCoat.roughness = 0.05;
    this.wellWater.clearCoat.indexOfRefraction = 1.333;
    this.wellWater.bumpTexture = this.waterNormal;
    if (this.wellWater.bumpTexture instanceof Texture) {
      this.wellWater.bumpTexture.uScale = 2.0;
      this.wellWater.bumpTexture.vScale = 2.0;
      this.wellWater.bumpTexture.level = 0.42;
    }
    this.wellWater.environmentIntensity = 2.8;
    this.materials.push(this.wellWater);

    // Soft contact AO decal
    this.contactAo = new PBRMaterial('mat_contact_ao', scene);
    this.contactAo.albedoTexture = aoDecalTex;
    this.contactAo.useAlphaFromAlbedoTexture = true;
    this.contactAo.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    this.contactAo.metallic = 0;
    this.contactAo.roughness = 1.0;
    this.contactAo.unlit = true;
    this.contactAo.zOffset = -1;
    this.materials.push(this.contactAo);

    this.ready = Promise.all(this.loadPromises).then(() => undefined);
  }

  private loadPbrAsset(scene: Scene, basePath: string, albedoExt: 'jpg' | 'png'): MaterialMapSet {
    const loadTex = (url: string, isColor: boolean): Texture => {
      let done = false;
      let texRef!: Texture;
      const p = new Promise<void>((resolve) => {
        const finish = () => {
          if (!done) {
            done = true;
            resolve();
          }
        };
        texRef = new Texture(
          url,
          scene,
          false,
          true,
          Texture.TRILINEAR_SAMPLINGMODE,
          finish,
          () => {
            console.warn('Failed to load PBR texture:', url);
            finish();
          },
        );
        texRef.gammaSpace = isColor;
        texRef.wrapU = Texture.WRAP_ADDRESSMODE;
        texRef.wrapV = Texture.WRAP_ADDRESSMODE;
        texRef.anisotropicFilteringLevel = 4;
      });
      this.loadPromises.push(p);
      return texRef;
    };

    const albedo = loadTex(`${basePath}_albedo.${albedoExt}`, true);
    const normal = loadTex(`${basePath}_normal.png`, false);
    const orm = loadTex(`${basePath}_orm.png`, false);
    return { albedo, normal, orm };
  }

  private makePbr(
    scene: Scene,
    name: string,
    maps: MaterialMapSet,
    uScale: number,
    vScale: number,
    bumpLevel: number,
    aoStrength: number,
  ): PBRMaterial {
    const mat = new PBRMaterial(name, scene);
    mat.albedoTexture = maps.albedo;
    mat.bumpTexture = maps.normal;
    mat.metallicTexture = maps.orm;
    mat.useAmbientOcclusionFromMetallicTextureRed = true;
    mat.useRoughnessFromMetallicTextureGreen = true;
    mat.useMetallnessFromMetallicTextureBlue = true;
    mat.useRoughnessFromMetallicTextureAlpha = false;
    mat.metallic = 1.0;
    mat.roughness = 1.0;
    mat.ambientTextureStrength = aoStrength;

    if (mat.albedoTexture instanceof Texture) {
      mat.albedoTexture.uScale = uScale;
      mat.albedoTexture.vScale = vScale;
    }
    if (mat.bumpTexture instanceof Texture) {
      mat.bumpTexture.uScale = uScale;
      mat.bumpTexture.vScale = vScale;
      mat.bumpTexture.level = bumpLevel;
    }
    if (mat.metallicTexture instanceof Texture) {
      mat.metallicTexture.uScale = uScale;
      mat.metallicTexture.vScale = vScale;
    }

    this.materials.push(mat);
    return mat;
  }

  public dispose(): void {
    for (const m of this.materials) m.dispose();
    for (const set of this.mapSets) {
      set.albedo.dispose();
      set.normal.dispose();
      set.orm.dispose();
    }
    for (const tex of this.extraTextures) tex.dispose();
  }
}
