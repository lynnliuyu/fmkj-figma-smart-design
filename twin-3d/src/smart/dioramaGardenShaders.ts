// ============================================================================
// Issue #661: 园林实体沙盘专属 GLSL 着色器集合
// - 4 层真 3D 莫兰迪石灰华阶梯台地（GARDEN_TERRACE_*）
// - 微下沉镜面景观水池（GARDEN_WATER_*）
// - 建筑设计院模型风白模树阵与零开销落地影（MODEL_TREE_*）
// - 3000K 庭院柱状地灯与地面柔光晕（BOLLARD_*）
// ============================================================================

export const GARDEN_TERRACE_VERT = /* glsl */ `
attribute vec2 aTierMeta;

varying vec3 vNormalW;
varying vec3 vLocalPos;
varying vec2 vTierMeta;

void main() {
  vLocalPos = position;
  vTierMeta = aTierMeta;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const GARDEN_TERRACE_FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform vec2 uPedestalHalfXZ;
uniform float uDayWeight;
uniform float uSunsetWeight;
uniform float uNightWeight;
uniform float uNightFactor;
uniform float uReveal;
uniform float uWeatherDim;

varying vec3 vNormalW;
varying vec3 vLocalPos;
varying vec2 vTierMeta;

vec3 srgbToLin(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  float tierCode = vTierMeta.x;
  float rNorm = vTierMeta.y;
  float distAlpha = 1.0 - smoothstep(0.68, 0.98, rNorm);
  float alpha = clamp(uReveal * distAlpha, 0.0, 1.0);
  if (alpha <= 0.008) discard;

  vec3 n = normalize(vNormalW);
  vec3 sunDir = normalize(uSunDir);
  float topMask = smoothstep(0.55, 0.90, n.y);
  float riserMask = 1.0 - topMask;
  float ndl = clamp(dot(n, sunDir), 0.0, 1.0);

  // 高定莫兰迪暖灰苔石 / 温润石灰华 / 深夜墨翠石板色板（严禁廉价饱和假草绿！）
  float t = clamp(tierCode, 0.0, 1.0);
  float isCoping = step(tierCode, -0.5);

  vec3 dayLow = srgbToLin(vec3(0.895, 0.878, 0.838));
  vec3 dayHigh = srgbToLin(vec3(0.770, 0.798, 0.742));
  vec3 dayCoping = srgbToLin(vec3(0.955, 0.938, 0.905));

  vec3 sunsetLow = srgbToLin(vec3(0.615, 0.510, 0.415));
  vec3 sunsetHigh = srgbToLin(vec3(0.415, 0.395, 0.315));
  vec3 sunsetCoping = srgbToLin(vec3(0.730, 0.605, 0.485));

  vec3 nightLow = srgbToLin(vec3(0.118, 0.155, 0.145));
  vec3 nightHigh = srgbToLin(vec3(0.075, 0.108, 0.102));
  vec3 nightCoping = srgbToLin(vec3(0.175, 0.192, 0.205));

  vec3 baseDay = mix(mix(dayLow, dayHigh, t), dayCoping, isCoping);
  vec3 baseSunset = mix(mix(sunsetLow, sunsetHigh, t), sunsetCoping, isCoping);
  vec3 baseNight = mix(mix(nightLow, nightHigh, t), nightCoping, isCoping);

  vec3 baseCol = baseDay * uDayWeight + baseSunset * uSunsetWeight + baseNight * uNightWeight;

  // 细腻石灰华哑光微石纹肌理
  float grain = (vNoise(vLocalPos.xz * 4.5) * 0.6 + vNoise(vLocalPos.xz * 13.0) * 0.4) - 0.5;
  baseCol *= 1.0 + grain * 0.055;

  // 真实 3D 阶梯侧立面方向明暗对比 + 顶沿微亮倒角（凸显千层实体建筑沙盘物理厚度！）
  vec3 daySunTint = srgbToLin(vec3(1.0, 0.98, 0.94));
  vec3 sunsetSunTint = srgbToLin(vec3(1.0, 0.78, 0.54));
  vec3 nightRimTint = srgbToLin(vec3(0.42, 0.54, 0.72));
  vec3 lightTint = daySunTint * uDayWeight + sunsetSunTint * uSunsetWeight + nightRimTint * uNightWeight;

  vec3 shadowTint = srgbToLin(vec3(0.78, 0.83, 0.90)) * uDayWeight
                  + srgbToLin(vec3(0.42, 0.47, 0.62)) * uSunsetWeight
                  + srgbToLin(vec3(0.55, 0.65, 0.80)) * uNightWeight;

  // 侧立面拉出鲜明雕塑受光/背光反差（千层实体石灰华台地的物理厚度一眼震撼！）
  float riserLit = mix(0.46, 1.22, smoothstep(0.0, 0.85, ndl));
  float topLit = mix(0.88, 1.06, smoothstep(0.15, 0.95, ndl));
  vec3 shaded = baseCol * mix(shadowTint, lightTint, ndl * 0.78 + 0.22) * mix(riserLit, topLit, topMask);

  // 阶梯侧立面强化立体折角阴影 + 顶面微亮收边
  shaded *= 1.0 - riserMask * 0.14;
  shaded += baseCol * smoothstep(0.42, 0.88, riserMask) * 0.05;

  // 夜晚/黄昏：靠近住宅中庭与水池边的极柔和 3000K 暖金环境溢光
  float duskOrNight = clamp(uNightWeight + uSunsetWeight * 0.45, 0.0, 1.0);
  if (duskOrNight > 0.01) {
    vec2 q = abs(vLocalPos.xz) - uPedestalHalfXZ;
    float dBox = max(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0), 0.0);
    float warmReach = exp(-dBox / 4.2) * (0.45 + 0.55 * isCoping);
    shaded += srgbToLin(vec3(0.98, 0.76, 0.46)) * warmReach * 0.14 * duskOrNight;
  }

  shaded *= uWeatherDim;

  // 平滑溶入无影棚大气雾
  float fogAmt = smoothstep(0.44, 0.96, rNorm) * 0.74;
  vec3 col = mix(shaded, uFogColor, fogAmt);

  gl_FragColor = vec4(max(col, vec3(0.0)), alpha);
  #include <colorspace_fragment>
}
`;

export const GARDEN_WATER_VERT = /* glsl */ `
varying vec3 vWorldPos;
varying vec2 vUv;

void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const GARDEN_WATER_FRAG = /* glsl */ `
uniform vec3 uZenithColor;
uniform vec3 uHorizonColor;
uniform vec3 uHaloColor;
uniform vec3 uSunDir;
uniform float uDayWeight;
uniform float uSunsetWeight;
uniform float uNightWeight;
uniform float uReveal;
uniform float uTime;

varying vec3 vWorldPos;
varying vec2 vUv;

vec3 srgbToLin(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

void main() {
  if (uReveal <= 0.01) discard;
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  vec2 p = vWorldPos.xz;

  // 极细腻微涟漪镜面水法线（安静如黑石镜面水池，绝无粗条纹！）
  float w1 = sin(p.x * 2.4 + p.y * 1.7 + uTime * 0.65) * 0.5
           + sin(p.x * 4.9 - p.y * 3.4 - uTime * 0.52) * 0.35
           + cos(p.x * 8.1 + p.y * 6.2 + uTime * 0.84) * 0.15;
  float w2 = cos(p.x * 2.1 - p.y * 3.1 + uTime * 0.58) * 0.5
           + sin(p.x * 5.2 + p.y * 3.9 - uTime * 0.68) * 0.35
           + sin(p.x * 8.7 - p.y * 6.8 + uTime * 0.79) * 0.15;
  vec3 n = normalize(vec3(w1 * 0.016, 1.0, w2 * 0.016));

  // Schlick Fresnel 镜面反射
  float ndv = clamp(dot(n, viewDir), 0.0, 1.0);
  float fresnel = 0.08 + 0.88 * pow(1.0 - ndv, 3.4);

  // 镜面天光反射 + 深水底基调
  vec3 reflDir = reflect(-viewDir, n);
  float skyElev = clamp(reflDir.y, 0.0, 1.0);
  vec3 skyRefl = mix(uHorizonColor, uZenithColor, pow(skyElev, 0.62));

  vec3 dayWaterDeep = srgbToLin(vec3(0.32, 0.50, 0.60));
  vec3 sunsetWaterDeep = srgbToLin(vec3(0.14, 0.19, 0.30));
  vec3 nightWaterDeep = srgbToLin(vec3(0.026, 0.052, 0.086));
  vec3 waterDeep = dayWaterDeep * uDayWeight + sunsetWaterDeep * uSunsetWeight + nightWaterDeep * uNightWeight;

  // 靠池边微暗深度收口
  vec2 edgeD = min(vUv, 1.0 - vUv);
  float edgeShadow = smoothstep(0.0, 0.14, min(edgeD.x, edgeD.y));
  vec3 col = mix(waterDeep * (0.74 + 0.26 * edgeShadow), skyRefl * mix(1.14, 0.90, uNightWeight), clamp(fresnel * 1.25, 0.20, 0.84));

  // 太阳 / 黄昏 / 月光精细镜面高光波光
  vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
  float spec = pow(max(dot(n, halfVec), 0.0), 96.0);
  col += uHaloColor * spec * (0.68 * uDayWeight + 1.10 * uSunsetWeight + 0.26 * uNightWeight);

  // 夜晚 / 黄昏：面向主屋与 4 盏池岸地灯的静谧镜面暖金倒影（丝滑点状柔光柱，彻底消除波纹斑马条！）
  float duskOrNight = clamp(uNightWeight + uSunsetWeight * 0.55, 0.0, 1.0);
  if (duskOrNight > 0.01) {
    vec3 warmRefl = srgbToLin(vec3(1.0, 0.80, 0.48));
    float microRipple = 0.88 + 0.12 * (w1 * 0.6 + w2 * 0.4);
    float reflAcc = 0.0;
    for (int i = 0; i < 4; i++) {
      float lampV = 0.10 + float(i) * 0.2667;
      float dv = (vUv.y - lampV) * 7.5;
      float du = (1.0 - vUv.x) * 2.2;
      float streak = exp(-dv * dv * (1.2 + du * 0.9)) * exp(-du * 1.45);
      reflAcc += streak;
    }
    float houseAmbient = exp(-(1.0 - vUv.x) * 2.6) * 0.16;
    col += warmRefl * (reflAcc * 0.34 + houseAmbient) * microRipple * duskOrNight;
  }

  gl_FragColor = vec4(max(col, vec3(0.0)), clamp(uReveal * 0.96, 0.0, 1.0));
  #include <colorspace_fragment>
}
`;

export const MODEL_TREE_TRUNK_VERT = /* glsl */ `
attribute vec2 aTreeMeta;
attribute float aIsShadow;
varying vec3 vNormalW;
varying vec2 vTreeMeta;
varying vec2 vLocalXZ;
varying float vIsShadow;

void main() {
  vTreeMeta = aTreeMeta;
  vLocalXZ = position.xz;
  vIsShadow = aIsShadow;
  vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const MODEL_TREE_TRUNK_FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uDayWeight;
uniform float uSunsetWeight;
uniform float uNightWeight;
uniform float uReveal;

varying vec3 vNormalW;
varying vec2 vTreeMeta;
varying vec2 vLocalXZ;
varying float vIsShadow;

vec3 srgbToLin(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

void main() {
  float rNorm = vTreeMeta.y;
  float distFade = 1.0 - smoothstep(0.68, 0.96, rNorm);
  if (vIsShadow > 0.5) {
    float r = length(vLocalXZ) / 0.46;
    if (r >= 1.0) discard;
    float softShadow = exp(-r * r * 2.6) * (1.0 - smoothstep(0.6, 1.0, r));
    float sAlpha = softShadow * mix(0.32, 0.44, uNightWeight) * uReveal * distFade;
    if (sAlpha <= 0.006) discard;
    vec3 shadowTint = srgbToLin(mix(vec3(0.16, 0.18, 0.20), vec3(0.03, 0.04, 0.06), uNightWeight));
    gl_FragColor = vec4(shadowTint, sAlpha);
    #include <colorspace_fragment>
    return;
  }

  float alpha = clamp(uReveal * distFade, 0.0, 1.0);
  if (alpha <= 0.01) discard;

  float ndl = clamp(dot(normalize(vNormalW), normalize(uSunDir)), 0.0, 1.0);
  vec3 dayTrunk = srgbToLin(vec3(0.32, 0.28, 0.24));
  vec3 sunsetTrunk = srgbToLin(vec3(0.22, 0.17, 0.15));
  vec3 nightTrunk = srgbToLin(vec3(0.08, 0.085, 0.105));
  vec3 col = (dayTrunk * uDayWeight + sunsetTrunk * uSunsetWeight + nightTrunk * uNightWeight) * (0.72 + 0.42 * ndl);
  col = mix(col, uFogColor, smoothstep(0.45, 0.94, rNorm) * 0.65);

  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}
`;

export const MODEL_TREE_CANOPY_VERT = /* glsl */ `
attribute vec2 aTreeMeta;
varying vec3 vNormalW;
varying float vLocalY;
varying vec2 vTreeMeta;

void main() {
  vTreeMeta = aTreeMeta;
  vLocalY = clamp((position.y - 0.42) / 0.56, 0.0, 1.0);
  vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const MODEL_TREE_CANOPY_FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uDayWeight;
uniform float uSunsetWeight;
uniform float uNightWeight;
uniform float uReveal;
uniform float uWeatherDim;

varying vec3 vNormalW;
varying float vLocalY;
varying vec2 vTreeMeta;

vec3 srgbToLin(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

void main() {
  float toneSeed = vTreeMeta.x;
  float rNorm = vTreeMeta.y;
  float alpha = clamp(uReveal * (1.0 - smoothstep(0.68, 0.97, rNorm)) * 0.97, 0.0, 1.0);
  if (alpha <= 0.01) discard;

  vec3 n = normalize(vNormalW);
  float ndl = clamp(dot(n, normalize(uSunDir)) * 0.5 + 0.5, 0.0, 1.0);
  float skyTop = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);

  // 高定建筑事务所模型树色板（莫兰迪灰橄榄/烟熏尤加利磨砂模型树，与浅石灰华台地形成高级色相层次，绝非棉花球或塑料亮绿！）
  vec3 dayLitA = srgbToLin(vec3(0.745, 0.785, 0.705));
  vec3 dayLitB = srgbToLin(vec3(0.640, 0.695, 0.610));
  vec3 dayShade = srgbToLin(vec3(0.410, 0.465, 0.435));

  vec3 sunsetLitA = srgbToLin(vec3(0.755, 0.595, 0.425));
  vec3 sunsetLitB = srgbToLin(vec3(0.575, 0.505, 0.375));
  vec3 sunsetShade = srgbToLin(vec3(0.185, 0.225, 0.305));

  vec3 nightLitA = srgbToLin(vec3(0.145, 0.205, 0.190));
  vec3 nightLitB = srgbToLin(vec3(0.108, 0.162, 0.152));
  vec3 nightShade = srgbToLin(vec3(0.058, 0.088, 0.098));

  vec3 litCol = mix(dayLitA, dayLitB, toneSeed) * uDayWeight
              + mix(sunsetLitA, sunsetLitB, toneSeed) * uSunsetWeight
              + mix(nightLitA, nightLitB, toneSeed) * uNightWeight;
  vec3 shadeCol = dayShade * uDayWeight + sunsetShade * uSunsetWeight + nightShade * uNightWeight;

  vec3 col = mix(shadeCol, litCol, smoothstep(0.14, 0.88, ndl * 0.68 + skyTop * 0.32));

  // 树冠下方柔和暗部 + 夜晚极微暖庭院地上打光
  col *= mix(0.78, 1.06, vLocalY);
  float duskOrNight = clamp(uNightWeight + uSunsetWeight * 0.45, 0.0, 1.0);
  if (duskOrNight > 0.01) {
    float underBounce = (1.0 - vLocalY) * (1.0 - smoothstep(0.25, 0.78, rNorm));
    col += srgbToLin(vec3(1.0, 0.78, 0.46)) * underBounce * 0.14 * duskOrNight;
  }

  col *= uWeatherDim;
  col = mix(col, uFogColor, smoothstep(0.45, 0.95, rNorm) * 0.72);

  gl_FragColor = vec4(max(col, vec3(0.0)), alpha);
  #include <colorspace_fragment>
}
`;

export const BOLLARD_VERT = /* glsl */ `
attribute float aRNorm;
varying float vLocalY;
varying float vRNorm;

void main() {
  vLocalY = position.y / 0.52;
  vRNorm = aRNorm;
  vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const BOLLARD_FRAG = /* glsl */ `
uniform float uDuskOrNight;
uniform float uReveal;

varying float vLocalY;
varying float vRNorm;

vec3 srgbToLin(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

void main() {
  float alpha = clamp(uReveal * (1.0 - smoothstep(0.7, 0.98, vRNorm)), 0.0, 1.0);
  if (alpha <= 0.01) discard;
  float capMask = smoothstep(0.60, 0.72, vLocalY) * (1.0 - smoothstep(0.92, 0.98, vLocalY));
  vec3 bronzeCol = srgbToLin(mix(vec3(0.28, 0.25, 0.22), vec3(0.09, 0.09, 0.11), uDuskOrNight));
  vec3 diffuserDay = srgbToLin(vec3(0.92, 0.87, 0.78));
  vec3 diffuserLit = srgbToLin(vec3(1.0, 0.84, 0.54)) * 1.6;
  vec3 col = mix(bronzeCol, mix(diffuserDay, diffuserLit, uDuskOrNight), capMask);
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}
`;

export const BOLLARD_HALO_VERT = /* glsl */ `
attribute float aRNorm;
varying vec2 vUv;
varying float vRNorm;

void main() {
  vUv = uv;
  vRNorm = aRNorm;
  vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const BOLLARD_HALO_FRAG = /* glsl */ `
uniform float uGlowStrength;
uniform float uReveal;
uniform vec3 uGlowColor;

varying vec2 vUv;
varying float vRNorm;

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float d2 = dot(p, p);
  if (d2 >= 1.0) discard;
  float falloff = exp(-d2 * 4.4) * (1.0 - smoothstep(0.52, 1.0, d2));
  float alpha = clamp(falloff * uGlowStrength * uReveal * (1.0 - smoothstep(0.65, 0.96, vRNorm)), 0.0, 0.85);
  if (alpha <= 0.004) discard;
  gl_FragColor = vec4(uGlowColor, alpha);
  #include <colorspace_fragment>
}
`;
