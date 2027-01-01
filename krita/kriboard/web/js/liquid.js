/* 液态玻璃光学引擎（web/js/liquid.js）—— 仅在「液态」主题下工作。
   移植与重绘说明（开源声明同步见 设置 → 开源项目与许可 与 web/licenses/THIRD_PARTY_NOTICES.txt）：
   - 光学模型参考公开的 Liquid Glass WebGL 实现（https://liquid.refract.im/launch/，超圆角 SDF、
     内外双倒角折射、13-tap 渐进模糊链、边缘色溢 bleed、key/fill 高光与 NSGlassEffectView 按压反馈），
     该模型由 mochi-compose（Apache-2.0，见 THIRD_PARTY_NOTICES）获原作者许可移植收录；
     按压弹簧与光晕参数参考 mochi-compose（Apache-2.0）的 LiquidPress.kt。
   - 尺寸与圆角令牌参考 Glasmio（Apache-2.0）的 GlassTokens.kt。
   - yzrt（GPL-2.0）与 MeiloX / HyperPods-X（GPL-3.0）仅作视觉交互灵感参考，未复制其代码。

   为什么不用纯 backdrop-filter 糊一层就交差：
   磨砂玻璃只会「把背景变模糊」，不会「把背景折弯」。真正的液态玻璃边缘像凸透镜一样把背后的
   光折射放大、边缘有一圈亮边和色散、按下时光晕从手指落点亮起来并微微向外胀。

   本引擎的做法：
   - 全页面只用一个 WebGL2 上下文画在一块透明画布 #lglass 上（放在 #wall 之上、#app 之下），
     卡片与按钮文字仍在原生 DOM 里，清晰度、点击、滚动完全不变；
   - 显示用壁纸底图与折射采样用纹理来自同一块 2D 画布，中心和边缘严丝合缝对得上；
   - 分两趟画：先把壁纸 + 外层模块玻璃合进一张离屏纹理，再让模块里的玻璃小按钮去折射它，
     所以按钮透出来的是「玻璃卡片上的玻璃」，有真实的厚度层次；
   - 弹簧与光晕停下后就不再重绘（preserveDrawingBuffer 保留画面），待机 GPU 占用为 0；
     若设备不支持 WebGL2 或开了「省电」，自动退回 CSS 液态玻璃，绝不留白块。 */

(function () {
  'use strict';

  var root = document.documentElement;
  var canvas = null, gl = null;
  var inited = false, ok = false;
  var P_COPY = null, P_DOWN = null, P_GLASS = null, vbo = null, fbo = null;

  var STYLE_KEY = 'kriboard.liquid.style.v1';
  // 用户明确反馈「均衡」档会把液态玻璃弄黑，只保留清透液态玻璃，忽略旧的均衡缓存。
  function curStyle() { return 'clear'; }
  var stylePref = curStyle();

  var W = 1, H = 1, dpr = 1, backScale = 1, backW = 1, backH = 1, backLevels = 1;
  var texWall = null, texMid = null, wallCanvas = null, wallCtx = null, midCanvasCtx = null;
  var wallDirty = true, wallSig = '', imgCache = null, imgKey = '', wallIsLight = false, lumaStable = 0;

  var items = [];        // 当前跟踪的元素状态
  var rafOn = false, rafId = null, lastT = 0, lastDrawT = 0, idleCheckLeft = 0;
  var gesturePause = false, dirtyDraw = true;   // 抓手/色轮连续手势期间彻底挂起玻璃绘制
  var lastRectSig = '';
  var uiop = 1;

  var PRESS = { scale: 1.01875, down: [26, 0.5], up: [26.25, 0.505] };
  var PGLOW = { b: 0.12, g: 0.28, bIn: 0.014, bOut: 0.028, gIn: 0.06, gOut: 0.062, grow: 1.7, growT: 0.065 };

  function clamp(x, a, b) { return Math.min(b, Math.max(a, x)); }
  function spring(w, z, init) { return { x: init == null ? 1 : init, v: 0, t: init == null ? 1 : init, w: w, z: z }; }
  function stepSpring(s, dt) {
    var k = s.w * s.w, c = 2 * s.z * s.w;
    var n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n, i;
    for (i = 0; i < n; i++) { s.v += (-k * (s.x - s.t) - c * s.v) * h; s.x += s.v * h; }
  }
  function springSettled(s) { return Math.abs(s.x - s.t) < 0.0004 && Math.abs(s.v) < 0.0004; }

  /* ==================== 着色器 ==================== */
  var VS = '#version 300 es\n' +
    'in vec2 a; uniform vec4 uQuad; out vec2 v;\n' +
    'void main(){ vec2 p = mix(uQuad.xy, uQuad.zw, a*0.5+0.5); v = p; gl_Position = vec4(p*2.0-1.0, 0., 1.); }';

  var COPY_FS = '#version 300 es\n' +
    'precision highp float; in vec2 v; out vec4 o;\n' +
    'uniform sampler2D t;\n' +
    'void main(){ o = textureLod(t, v, 0.0); }';

  // 13-tap 下采样：变量模糊下采样核，逐 mip 级生成柔和模糊链
  var DOWN_FS = '#version 300 es\n' +
    'precision highp float; in vec2 v; out vec4 o;\n' +
    'uniform sampler2D t; uniform vec2 uD; uniform float uLod;\n' +
    'vec4 s(vec2 off){ return textureLod(t, v + off*uD, uLod); }\n' +
    'void main(){\n' +
    '  vec4 c = s(vec2(0.));\n' +
    '  vec4 cross1 = s(vec2(-1.,0.)) + s(vec2(1.,0.)) + s(vec2(0.,-1.)) + s(vec2(0.,1.));\n' +
    '  vec4 diag = s(vec2(-1.,-1.)) + s(vec2(-1.,1.)) + s(vec2(1.,-1.)) + s(vec2(1.,1.));\n' +
    '  vec4 cross2 = s(vec2(-2.,0.)) + s(vec2(2.,0.)) + s(vec2(0.,-2.)) + s(vec2(0.,2.));\n' +
    '  vec4 r = c*0.10546875 + cross1*0.0902099609375 + diag*0.07708740234375 + cross2*0.05633544921875;\n' +
    '  r.rgb = mix(r.rgb, vec3(0.), vec3(lessThan(abs(r.rgb), vec3(1e-4))));\n' +
    '  o = r;\n' +
    '}';

  // GLASS_FS：超圆角 SDF + 内外倒角折射 + 色溢 + 面部 vibrant 矩阵 + 主/补光高光 + 按压高斯光晕。
  // uFlip 用于区分「画到屏幕」与「画进离屏 FBO」两种坐标朝向，保证两趟采样 UV 完全一致。
  var GLASS_FS = [
    '#version 300 es',
    'precision highp float; in vec2 v; out vec4 o;',
    '#define MAXE 12',
    'uniform vec2 uRes; uniform float uDpr; uniform float uFlip; uniform float uScroll; uniform float uBackScale;',
    'uniform sampler2D tBack; uniform vec2 uBackSize;',
    'uniform int uCount; uniform vec4 uEl[MAXE]; uniform vec4 uElR[MAXE]; uniform float uK;',
    'uniform float uInnerAmt, uInnerInvH, uOuterAmt, uOuterInvH, uRefrTh0, uRefrTh1, uRefrOpacity;',
    'uniform float uBlurRadius; uniform vec4 uBlurAlpha; uniform vec4 uBlurDist;',
    'uniform float uBleedAmt, uBleedInvH, uBleedBlur, uBleedD0, uBleedD1, uBleedOpacity; uniform vec2 uBleedDarken;',
    'uniform vec4 uBleed0, uBleed1, uBleed2;',
    'uniform float uShInvR, uShOpacity, uShFaceOpacity; uniform vec2 uShOffset; uniform vec3 uShColor;',
    'uniform float uRingOpacity, uRingMask, uRingRadius, uRingStroke; uniform vec2 uRingOffset;',
    'uniform float uBFRadius, uBFDarken, uBFLighten, uBFNormal, uBFEnabled;',
    'uniform vec4 uFace0, uFace1, uFace2; uniform float uFaceOpacity, uLumaComp, uClampLimit;',
    'uniform float uKFHeight, uKFSpread, uKFAmount, uKFOffset, uKFBias; uniform vec2 uKFDir;',
    'uniform float uHL; uniform vec4 uHLM0, uHLM1, uHLM2; uniform float uHLOval;',
    'uniform vec4 uCap; uniform float uCapOn; uniform float uFade;',
    'uniform float uTintA, uTintGrow; uniform vec4 uTM0, uTM1, uTM2; uniform int uTintBits;',
    'uniform vec4 uPr[MAXE]; uniform float uPrS[MAXE]; uniform int uPrOn;',
    'vec3 supercircle(vec2 p, vec2 b, float r, vec2 k){',
    '  r = abs(r);',
    '  float R = r * 1.5286649465560913;',
    '  float rr = mix(R, r, max(k.x, k.y));',
    '  vec2 q = p - b + rr;',
    '  vec2 u = abs(max(vec2(0.), (p - b + R) / R));',
    '  float L = length(u);',
    '  float umax = max(u.x, u.y), umin = min(u.x, u.y);',
    '  float t = umax == 0. ? 0. : clamp(umin / umax, 0., 1.);',
    '  float poly = (((-0.9260540008544922 * t + 3.1560099124908447) * t - 3.6412200927734375) * t + 1.268030047416687) * t + 0.2685309946537018;',
    '  float s1 = L + 1. - 1. / (1. - t * t * clamp(L, 0., 1.) * poly);',
    '  vec2 wv = max(vec2(0.), u * 1.5286649465560913 - 0.5286650061607361);',
    '  float s2 = length(wv) * 0.6541655659675598 + 0.3458344340324402;',
    '  float sg = (u.y > u.x) ? 1. : -1.;',
    '  float sel = clamp(0.5 - sg + sg * t, 0., 1.);',
    '  float f = mix(mix(s1, s2, k.x), mix(s1, s2, k.y), sel) - 1.;',
    '  vec2 m = max(vec2(0.), q);',
    '  float mm = dot(m, m);',
    '  vec2 n = (mm > 0. && m.x + m.y > 0.) ? m * inversesqrt(mm) : (q.x > q.y ? vec2(1., 0.) : vec2(0., 1.));',
    '  return vec3(min(max(q.x, q.y), 0.) + R * f, n);',
    '}',
    'float elD(int i, vec2 P){ return supercircle(abs(P - uEl[i].xy), uEl[i].zw, uElR[i].x, uElR[i].yz).x; }',
    'float smin(float a, float b, float k){ if (k <= 0.) return min(a, b); float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * 0.25; }',
    'float groupD(vec2 P){ float d = 1e5; for (int i = 0; i < MAXE; i++) { if (i >= uCount) break; d = smin(d, elD(i, P), uK); } return d; }',
    'vec3 unpremul(vec4 c){ vec3 r = mix(c.rgb, vec3(0.), vec3(lessThan(abs(c.rgb), vec3(1e-4)))); return r / max(c.a, 1e-4); }',
    'float lodFor(float r){ return max(0., log2(r < 2. ? r * 0.5 + 1. : r)); }',
    'vec4 sampleB(vec2 uv, float lod){',
    '  if (uCapOn > 0.) {',
    '    vec2 lo = (uCap.xy + vec2(0., uScroll)) * uBackScale / uBackSize, hi = (uCap.zw + vec2(0., uScroll)) * uBackScale / uBackSize;',
    '    vec2 ht = 1.0 * exp2(lod) / uBackSize; uv = clamp(uv, lo + ht, hi - ht);',
    '  }',
    '  return textureLod(tBack, uv, lod);',
    '}',
    'float bevel(float amt, float invH, float d){ float t = clamp(invH * -d, 0., 1.); return amt - clamp(sqrt((2. - t) * t), 0., 1.) * amt; }',
    'float ramp(float x, float a, float b){ return b == a ? step(a, x) : clamp((x - a) / (b - a), 0., 1.); }',
    'float blurAt(float x){',
    '  return uBlurAlpha.x - (uBlurAlpha.y * ramp(x, uBlurDist.x, uBlurDist.y) + uBlurAlpha.z * ramp(x, uBlurDist.y, uBlurDist.z) + uBlurAlpha.w * ramp(x, uBlurDist.z, uBlurDist.w));',
    '}',
    'float erfp(float x){ float s = clamp(x * 0.25 + 0.5, 0., 1.) * 4. - 2.; float s2 = s * s; return (((0.0029544830322265625 * s2 - 0.034454345703125) * s2 + 0.168212890625) * s2 - 0.560546875) * s + 0.5; }',
    'vec3 faceMatrix(vec3 c){',
    '  vec3 x = c;',
    '  if (uLumaComp > 0.) {',
    '    float L = dot(vec3(0.212646484375, 0.71533203125, 0.07220458984375), c);',
    '    float k = clamp(1. - L * uLumaComp, 0., 1.);',
    '    x = mix(vec3(k * L), k * c, (1. - k) * 0.300048828125 + 1.);',
    '  }',
    '  return vec3(dot(x, uFace0.xyz), dot(x, uFace1.xyz), dot(x, uFace2.xyz)) + vec3(uFace0.w, uFace1.w, uFace2.w);',
    '}',
    'float sdfAt(vec2 P){ return uCount == 1 ? elD(0, P) : groupD(P); }',
    'float tintGrad(float x){',
    '  if (x <= 0.) return 1.;',
    '  float t = clamp(x / 10., 0., 1.), s = t;',
    '  for (int i = 0; i < 6; i++) {',
    '    float m = 1. - s, xs = 3. * m * m * s * 0.60938 + 3. * m * s * s * 0.47124 + s * s * s;',
    '    float dx = 3. * m * m * 0.60938 + 6. * m * s * (0.47124 - 0.60938) + 3. * s * s * (1. - 0.47124);',
    '    s = clamp(s - (xs - t) / max(dx, 1e-4), 0., 1.);',
    '  }',
    '  float m = 1. - s; return 1. - (3. * m * m * s * 0.00663 + 3. * m * s * s * 0.99115 + s * s * s);',
    '}',
    'void main(){',
    '  vec2 P = vec2(gl_FragCoord.x, mix(gl_FragCoord.y, uRes.y - gl_FragCoord.y, uFlip)) / uDpr;',
    '  float d; vec2 n;',
    '  if (uCount == 1) {',
    '    vec2 p = P - uEl[0].xy;',
    '    vec3 sc = supercircle(abs(p), uEl[0].zw, uElR[0].x, uElR[0].yz);',
    '    d = sc.x; n = normalize(sc.yz * vec2(p.x >= 0. ? 1. : -1., p.y >= 0. ? 1. : -1.));',
    '  } else {',
    '    d = groupD(P);',
    '    vec2 e = vec2(0.25, 0.);',
    '    vec2 g = vec2(groupD(P + e.xy) - groupD(P - e.xy), groupD(P + e.yx) - groupD(P - e.yx));',
    '    n = dot(g, g) > 0. ? normalize(g) : vec2(1., 0.);',
    '    d /= clamp(length(g) * 2., 0.35, 1.);',
    '  }',
    '  float fw = max(fwidth(d), 1e-4);',
    '  float cov = clamp(0.5 - d / fw, 0., 1.);',
    '  vec2 uv = vec2(P.x, P.y + uScroll) * uBackScale / uBackSize;',
    '  vec2 dispN = n * uBackScale / uBackSize;',
    '  float hl = 0.;',
    '  if (uKFHeight > 0.) {',
    '    float eo = uKFOffset + d;',
    '    if (!(eo >= fw * 0.5 || cov >= 1.)) {',
    '      float w = (1. - cov) * clamp(-eo / fw + 0.5, 0., 1.);',
    '      float invS = 1. / max(1. - uKFSpread, 1e-4);',
    '      float dd = dot(uKFDir, n);',
    '      vec2 vv = clamp((vec2(dd, -dd) - uKFSpread) * invS, 0., 1.) * w;',
    '      vec2 r = vv / max(1. + uKFAmount * (1. - vv), vec2(1e-4));',
    '      hl = r.x + r.y;',
    '    }',
    '  }',
    '  float ring = 0.;',
    '  if (uRingOpacity > 0. && (cov > 0. || uRingMask < 1.)) {',
    '    float invR = 1. / max(uRingRadius, 1e-6);',
    '    float a1 = invR * sdfAt(P - uRingOffset), a2 = a1 + uRingStroke * invR;',
    '    ring = clamp(erfp(a1 * 0.7071067690849304) - erfp(a2 * 0.7071067690849304), 0., 1.) * mix(1., cov, uRingMask) * uRingOpacity;',
    '  }',
    '  float tA = 0.;',
    '  if (uTintA > 0.) {',
    '    float dt = d;',
    '    if (uCount > 1) { dt = 1e5; for (int i = 0; i < MAXE; i++) { if (i >= uCount) break; if (((uTintBits >> i) & 1) == 1) dt = smin(dt, elD(i, P), uK); } }',
    '    tA = uTintA * clamp(0.5 - (d - uTintGrow) / fw, 0., 1.) * tintGrad(dt);',
    '  }',
    '  vec4 shadow = vec4(0.);',
    '  if (cov < 1.) {',
    '    float amt = uShOpacity * erfp(uShInvR * sdfAt(P - uShOffset));',
    '    if (cov <= 0. && amt < 1e-6 && hl < 1e-6 && ring < 1e-6 && tA < 1e-6) discard;',
    '    shadow = vec4(uShColor, uShFaceOpacity) * amt;',
    '  }',
    '  vec4 res = vec4(0.);',
    '  if (cov > 0.) {',
    '    float disp = bevel(uInnerAmt, uInnerInvH, d);',
    '    vec3 c = unpremul(sampleB(uv + disp * dispN, lodFor(uBlurRadius * blurAt(disp + d))));',
    // 轻微色散：边缘折射最强处让 RGB 通道错开一点，玻璃才有「润」的彩边
    '    if (uRefrOpacity > 0.01 && abs(disp) > 0.5) {',
    '      float cd = clamp((disp + d) * (-uInnerInvH), 0., 1.);',
    '      vec2 cOff = dispN * (cd * 1.6);',
    '      float cr = unpremul(sampleB(uv + (disp * 1.02 + 0.7) * dispN + cOff, lodFor(uBlurRadius * blurAt(disp + d)))).r;',
    '      float cb = unpremul(sampleB(uv + (disp * 0.98 - 0.7) * dispN - cOff, lodFor(uBlurRadius * blurAt(disp + d)))).b;',
    '      c.r = mix(c.r, cr, 0.42); c.b = mix(c.b, cb, 0.42);',
    '    }',
    '    if (uBFEnabled > 0.5) {',
    '      float l2 = lodFor(uBFRadius);',
    '      vec2 off = vec2(l2 * 0.25) / uBackSize;',
    '      vec3 bf = unpremul((sampleB(uv + off, l2) + sampleB(uv - off, l2)) * 0.5);',
    '      vec3 r3 = uBFDarken * min(c, bf) + uBFLighten * max(c, bf) + (1. - uBFDarken - uBFLighten) * c;',
    '      c = mix(r3, bf, uBFNormal);',
    '    }',
    '    if (uRefrOpacity > 0.) {',
    '      float disp2 = bevel(uOuterAmt, uOuterInvH, d);',
    '      vec4 s2 = sampleB(uv + disp2 * dispN, lodFor(uBlurRadius * blurAt(disp2 + d)));',
    '      vec4 c2 = vec4(mix(s2.rgb, vec3(0.), vec3(lessThan(abs(s2.rgb), vec3(1e-4)))), s2.a);',
    '      vec4 cc = mix(vec4(c, 1.), c2, ramp(d, uRefrTh0, uRefrTh1) * uRefrOpacity);',
    '      c = cc.rgb;',
    '    }',
    '    if (uFaceOpacity > 0.) c = mix(c, faceMatrix(c), uFaceOpacity);',
    '    {',
    '      float bd = bevel(uBleedAmt, uBleedInvH, d);',
    '      vec3 b = unpremul(sampleB(uv + bd * dispN, lodFor(uBleedBlur)));',
    '      vec3 bc = vec3(dot(b, uBleed0.xyz), dot(b, uBleed1.xyz), dot(b, uBleed2.xyz)) + vec3(uBleed0.w, uBleed1.w, uBleed2.w);',
    '      float f = ramp(d, uBleedD0, uBleedD1);',
    '      float L = clamp(dot(c, vec3(0.2125, 0.7154, 0.0721)), 0., 1.);',
    '      float k = uBleedDarken.x * L + uBleedDarken.y;',
    '      float w = k * k * f; w = w * w * uBleedOpacity;',
    '      c = mix(c, bc, w);',
    '    }',
    '    res = vec4(c, 1.);',
    '  }',
    '  res = mix(shadow, res, cov);',
    '  res = res * (1. - ring) + vec4(0., 0., 0., ring);',
    '  if (hl > 1e-6) {',
    '    vec3 base = res.rgb; float a = res.a; vec3 bgS = vec3(0.);',
    '    if (a < 1.) {',
    '      vec3 s = unpremul(sampleB(uv, 0.));',
    '      vec3 s2 = s;',
    '      if (uFaceOpacity > 0.) { vec3 f2 = faceMatrix(s); f2 = uKFBias < 0. ? min(f2, s) : max(f2, s); s2 = mix(s, f2, uFaceOpacity * hl); }',
    '      base = s2 * (1. - a) + base; bgS = s;',
    '    }',
    '    vec3 base2 = (uKFBias * hl * (3. - 2. * base) + 1.) * base;',
    '    float na = (1. - a) * hl + a;',
    '    res = vec4(base2 - (1. - na) * bgS, na);',
    '  }',
    '  if (uClampLimit > 0.) { vec3 u = clamp(res.rgb / max(res.a, 1e-4), -0.75, uClampLimit); res.rgb = u * res.a; }',
    '  float ta = tA;',
    '  if (ta > 0.) {',
    '    vec3 dst = res.rgb + (1. - res.a) * unpremul(textureLod(tBack, uv, 0.));',
    '    vec3 v = clamp(vec3(dot(dst, uTM0.xyz), dot(dst, uTM1.xyz), dot(dst, uTM2.xyz)) + vec3(uTM0.w, uTM1.w, uTM2.w), 0., 1.);',
    '    res = vec4(ta * v + (1. - ta) * res.rgb, ta + (1. - ta) * res.a);',
    '  }',
    '  if (uPrOn > 0) {',
    '    for (int i = 0; i < MAXE; i++) {',
    '      if (i >= uCount) break;',
    '      vec4 q = uPr[i];',
    '      if (q.x + q.y < 1e-4) continue;',
    '      float ci = clamp(0.5 - elD(i, P) / fw, 0., 1.);',
    '      if (ci <= 0.) continue;',
    '      vec3 dst = res.rgb + (1. - res.a) * unpremul(textureLod(tBack, uv, 0.));',
    '      vec3 v = clamp(vec3(dot(dst, vec3(1.1575, -0.1431, -0.0144)), dot(dst, vec3(-0.0425, 1.057, -0.0145)), dot(dst, vec3(-0.0426, -0.143, 1.1856))) + 0.05, 0., 1.);',
    '      float ab = q.x * ci;',
    '      res = vec4(ab * v + (1. - ab) * res.rgb, ab + (1. - ab) * res.a);',
    '      vec2 dg = (P - q.zw) / uPrS[i];',
    '      float ag = q.y * 0.32 * exp(-0.5 * dot(dg, dg)) * ci;',
    '      res = vec4(ag + (1. - ag) * res.rgb, ag + (1. - ag) * res.a);',
    '    }',
    '  }',
    '  if (uHL > 0.) {',
    '    float dh; vec2 nh;',
    '    if (uCount == 1) {',
    '      vec2 p = P - uEl[0].xy, ap = abs(p), b = uEl[0].zw, s = max(b - uElR[0].x * 1.5286649465560913, 0.);',
    '      vec2 sg = vec2(p.x >= 0. ? 1. : -1., p.y >= 0. ? 1. : -1.);',
    '      if (ap.x > s.x && ap.y > s.y) { vec3 sc = supercircle(ap, b, uElR[0].x, uElR[0].yz); dh = sc.x; nh = sc.yz * sg; }',
    '      else { vec2 q = ap - b; dh = max(q.x, q.y); nh = (q.x > q.y ? vec2(1., 0.) : vec2(0., 1.)) * sg; }',
    '      nh = normalize(mix(nh, normalize(vec2(p.x, b.x * p.y / b.y)), uHLOval));',
    '    } else { dh = d; nh = n; }',
    '    float X = -dh, fwX = max(fwidth(X), 1e-4), c = nh.y;',
    '    float aa = clamp(X / fwX + 0.5, 0., 1.);',
    '    float s1 = clamp(X, 0., 1.), s8 = clamp(X / 8., 0., 1.);',
    '    float pk = aa * ((s1 < 1. ? 0.25 : 0.) + 0.75 * (1. - s1)) * clamp((1. - X) / fwX + 0.5, 0., 1.);',
    '    float pd = aa * (1. - s8) * clamp((8. - X) / fwX + 0.5, 0., 1.);',
    '    float K = pk * clamp((c - 0.13049) / 0.86951, 0., 1.), F = pk * clamp((-c - 0.13049) / 0.86951, 0., 1.);',
    '    float DK = pd * clamp((c - 0.59326) / 0.40674, 0., 1.), DF = pd * clamp((-c - 0.59326) / 0.40674, 0., 1.);',
    '    float H = X < -5. ? 0. : K + F + DK / (1. + 11.336 * (1. - DK)) + DF / (1. + 11.336 * (1. - DF));',
    '    if (H > 1e-4) {',
    '      vec3 dst = res.rgb + (1. - res.a) * unpremul(textureLod(tBack, uv, 0.));',
    '      vec3 v = clamp(1.0864 * (vec3(dot(dst, uHLM0.xyz), dot(dst, uHLM1.xyz), dot(dst, uHLM2.xyz)) + vec3(uHLM0.w, uHLM1.w, uHLM2.w)), -0.75, 1.0859375);',
    '      res = H <= 1. ? vec4(H * v + (1. - H) * res.rgb, H + (1. - H) * res.a) : vec4(clamp(mix(dst, v, H), 0., 1.), 1.);',
    '    }',
    '  }',
    '  o = res * uFade;',
    '}'
  ].join('\n');

  /* ==================== 配方（macOS 27 NSGlassEffectView 拟合配方） ==================== */
  var M = {
    regularDark: { face: [[1.23633, -0.2146, -0.02156, 0.125], [-0.06378, 1.08594, -0.02168, 0.125], [-0.06384, -0.21448, 1.27832, 0.125]],
                   bleed: [[0.86719, -0.44702, -0.04504, 0.125], [-0.13281, 0.55322, -0.04514, 0.125], [-0.13293, -0.44702, 0.95508, 0.125]] },
    regularLight: { face: [[0.86328, -0.32617, -0.03284, 0.52002], [-0.09692, 0.63379, -0.03296, 0.52002], [-0.09698, -0.32617, 0.92725, 0.52002]],
                    bleed: [[0.96631, -0.78662, -0.07935, 0.8999], [-0.23389, 0.41333, -0.07947, 0.8999], [-0.23389, -0.78662, 1.12012, 0.8999]] },
    clearDark: { face: [[1.045, -0.045, -0.005, 0.045], [-0.02, 1.01, -0.005, 0.045], [-0.02, -0.045, 1.06, 0.045]],
                 bleed: [[0.99805, -0.67969, -0.06848, 0.38], [-0.2019, 0.52051, -0.0686, 0.38], [-0.20203, -0.6792, 1.13184, 0.38]] }
  };

  function recipe(style, dark, h) {
    if (style === 'clear') {
      // 清透液态：低模糊、强透镜折射，让背后壁纸被弯进来（yzrt 那种水感）
      return {
        innerAmt: -Math.min(0.62 * h, 46), innerInvH: 1 / Math.min(18, 0.32 * h),
        outerAmt: 0.18 * h, outerInvH: 1 / (0.12 * h), refrOpacity: 0.85,
        blurPt: 2.4, blurAlpha: [0.22, 0.1, 0, -0.5], blurDist: [-h / 2, -1, 0, 0],
        bleedAmt: 0.22 * h, bleedInvH: 1 / (0.22 * h), bleedBlurPt: 0.16 * h, bleedOpacity: dark ? 0.32 : 0.24,
        bleedDarken: dark ? [-0.4, 0.8] : [0.5, 0.4], bleed: dark ? M.clearDark.bleed : M.regularLight.bleed,
        shadowRadius: 8, shadowOpacity: dark ? 0.22 : 0.14, ringOpacity: 0.05,
        bfEnabled: 0, bfRadiusPt: 0, bfDarken: 0, bfLighten: 0, bfNormal: 0,
        face: dark ? M.clearDark.face : M.regularLight.face, lumaComp: dark ? 0.08 : 0, clampLimit: dark ? 1.09 : 1.03,
        kfSpread: 0.25879, kfAmount: 0.5, kfBias: -0.2, highlight: 2
      };
    }
    var a0 = clamp((h - 64) / 120, 0.12, 0.8), full = h > 64, m = dark ? M.regularDark : M.regularLight;
    return {
      innerAmt: -Math.min(h / 2, 60), innerInvH: 1 / Math.min(20, h / 4),
      outerAmt: Math.max(h / 4, 16), outerInvH: 1 / Math.max(h / 5, 16), refrOpacity: 0.6,
      blurPt: 8, blurAlpha: [a0, a0 / 2, a0 / 2 - 0.5, -0.5], blurDist: [-h / 2, -1, 0, 0],
      bleedAmt: 0.35 * h, bleedInvH: 1 / (0.35 * h), bleedBlurPt: 0.28 * h, bleedOpacity: full ? (dark ? a0 : 0.625 * a0) : 0,
      bleedDarken: dark ? [-1, 1] : [1, 0], bleed: m.bleed,
      shadowRadius: Math.max(1, Math.min((5 * h - 224) / 24, 24)),
      shadowOpacity: full ? (dark ? clamp(0.1333 + (h - 80) * 0.0058333, 0, 0.6) : 0.2) : 0.08,
      ringOpacity: full ? 0.06 : 0.03,
      bfEnabled: 1, bfRadiusPt: 12.79688, bfDarken: dark ? 0.8999 : 0, bfLighten: dark ? 0 : 0.8999, bfNormal: 0.5,
      face: m.face, lumaComp: dark ? clamp(0.4 + (h - 64) / 160, 0.4, 0.65) : 0.06, clampLimit: dark ? 1.12993 : 1.03106,
      kfSpread: dark ? 0.25879 : -0.27563, kfAmount: 0.5, kfBias: -0.25, highlight: 1
    };
  }

  function hsl2rgb(h, s, l) {
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    function f(t) {
      t -= Math.floor(t);
      return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
    }
    return [clamp(f(h + 1 / 3), 0, 1), clamp(f(h), 0, 1), clamp(f(h - 1 / 3), 0, 1)];
  }

  function tintMatrix(c, darkVariant) {
    var r = c[0], g = c[1], b = c[2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, W3 = [0.2126, 0.7152, 0.0722];
    if (mx - mn < 0.0003) {
      var cb = l + (1 - l) * 0.8, cd = 0.2 * l, k = 0.25 / cb / (1 - cd), o = (1 - (1 - 0.75 * l) / cb) / (1 - cd);
      return [[k, 0, 0, o], [0, k, 0, o], [0, 0, k, o]];
    }
    var d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    var h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
    var arr = darkVariant ? [c, hsl2rgb(h, clamp(0.95 * s, 0, 1), clamp(1.1 * l, 0, 1)), 0.15, 0.75] : [hsl2rgb(h, clamp(1.2 * s, 0, 1), clamp(0.6 * l, 0, 1)), c, 0.15, 1.0];
    var A = arr[0], B = arr[1], b0 = arr[2], b1 = arr[3];
    return [0, 1, 2].map(function (i) { var k = (B[i] - A[i]) / (b1 - b0); return [k * W3[0], k * W3[1], k * W3[2], A[i] - k * b0]; });
  }

  function cornerK(halfW, halfH, r) {
    if (r <= 0) return [0.01, 1, 1];
    var R = r * 1.5286649465560913, den = R - r;
    return [r, clamp((R - halfW) / den, 0, 1), clamp((R - halfH) / den, 0, 1)];
  }

  function hexToRgb01(hex) {
    if (!hex) return null;
    hex = String(hex).replace('#', '').trim();
    if (hex.length === 3) hex = hex.charAt(0) + hex.charAt(0) + hex.charAt(1) + hex.charAt(1) + hex.charAt(2) + hex.charAt(2);
    if (hex.length !== 6) return null;
    return [parseInt(hex.substr(0, 2), 16) / 255, parseInt(hex.substr(2, 2), 16) / 255, parseInt(hex.substr(4, 2), 16) / 255];
  }

  /* ==================== GL 基础 ==================== */
  function compile(type, src) {
    var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      var info = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error('shader: ' + info);
    }
    return s;
  }
  function program(fs) {
    var p = gl.createProgram();
    var vs = compile(gl.VERTEX_SHADER, VS), fsh = compile(gl.FRAGMENT_SHADER, fs);
    gl.attachShader(p, vs); gl.attachShader(p, fsh);
    gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
    var n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS), u = {};
    for (var i = 0; i < n; i++) { var name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, name); }
    return { p: p, u: u };
  }
  function quad(prog, x0, y0, x1, y1) {
    gl.uniform4f(prog.u.uQuad, x0 == null ? 0 : x0, y0 == null ? 0 : y0, x1 == null ? 1 : x1, y1 == null ? 1 : y1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function buildMips(tex) {
    gl.disable(gl.BLEND);
    gl.useProgram(P_DOWN.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(P_DOWN.u.t, 0);
    for (var L = 1; L < backLevels; L++) {
      var w = Math.max(1, backW >> L), h = Math.max(1, backH >> L);
      var sw = Math.max(1, backW >> (L - 1)), sh = Math.max(1, backH >> (L - 1));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, L - 1);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, L - 1);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, L);
      gl.viewport(0, 0, w, h);
      gl.uniform2f(P_DOWN.u.uD, 1 / sw, 1 / sh);
      gl.uniform1f(P_DOWN.u.uLod, L - 1);
      quad(P_DOWN);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, backLevels - 1);
  }

  function allocTargets() {
    var bw = backW, bh = backH;
    backLevels = Math.max(1, Math.min(8, 1 + Math.floor(Math.log2(Math.max(1, Math.min(bw, bh))))));
    if (texWall) gl.deleteTexture(texWall);
    if (texMid) gl.deleteTexture(texMid);
    texWall = gl.createTexture(); texMid = gl.createTexture();
    [texWall, texMid].forEach(function (t) {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, backLevels, gl.RGBA8, bw, bh);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    });
    if (!fbo) fbo = gl.createFramebuffer();
    wallDirty = true;
  }

  function resize() {
    W = Math.max(1, window.innerWidth || root.clientWidth || 1);
    H = Math.max(1, window.innerHeight || root.clientHeight || 1);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    // 背景纹理分辨率：手机 1~1.5 texel/pt，高分屏清晰且总像素受控
    backScale = Math.min(Math.max(1, dpr * 0.75), 1600 / W, Math.sqrt(1400000 / (W * H)));
    backScale = Math.max(0.75, backScale);
    backW = Math.max(1, Math.round(W * backScale));
    backH = Math.max(1, Math.round(H * backScale));
    if (wallCanvas) { wallCanvas.width = backW; wallCanvas.height = backH; }
    if (ok) allocTargets();
    wallDirty = true;
    invalidate(true);
  }

  /* ==================== 壁纸底图绘制 ==================== */
  function parseColorList(str) {
    // 从 CSS 渐变字符串里提取颜色 token（支持 var(--tint) 先替换）
    var out = [];
    if (!str) return out;
    var re = /#[0-9a-fA-F]{3,8}|rgba?\([^)]+\)|hsla?\([^)]+\)/g, m;
    while ((m = re.exec(str)) !== null) {
      var c = m[0];
      if (c.charAt(0) === '#') {
        if (c.length === 4 || c.length === 5) {
          c = '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3] + (c.length === 5 ? c[4] + c[4] : '');
        }
        var a = 1, hex = c.slice(1);
        if (hex.length === 8) { a = parseInt(hex.substr(6, 2), 16) / 255; hex = hex.substr(0, 6); }
        c = hexToRgb01(hex);
        out.push('rgba(' + Math.round(c[0] * 255) + ',' + Math.round(c[1] * 255) + ',' + Math.round(c[2] * 255) + ',' + a + ')');
      } else {
        out.push(c);
      }
    }
    return out;
  }

  /* 用颜色 token 在 2D 画布上铺一张通透有层次的底图 */
  function paintGradientLayers(ctx, w, h, cssStr, fallbackHex) {
    var cols = parseColorList(cssStr);
    if (!cols.length) {
      cols = fallbackHex ? [fallbackHex] : ['#183247', '#122436', '#1e1b24'];
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    // 基色线性渐变：取首尾主色铺底
    var lg = ctx.createLinearGradient(0, 0, w * 0.35, h);
    for (var i = 0; i < cols.length; i++) lg.addColorStop(cols.length === 1 ? 0 : i / (cols.length - 1), cols[i]);
    ctx.fillStyle = lg;
    ctx.fillRect(0, 0, w, h);
    // 把中间的颜色提成大团柔和色晕（模拟多光源透出效果，也让边缘折射有东西可折）
    var blobs = [
      [0.16, 0.14, 0.62, 0], [0.86, 0.30, 0.56, Math.min(1, cols.length - 1)],
      [0.24, 0.84, 0.66, Math.floor(cols.length / 2)], [0.84, 0.88, 0.58, cols.length - 1]
    ];
    for (var b = 0; b < blobs.length; b++) {
      var bx = blobs[b][0] * w, by = blobs[b][1] * h, br = blobs[b][2] * Math.max(w, h);
      var col = cols[blobs[b][3]] || cols[0];
      var rg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
      rg.addColorStop(0, col);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.52;
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawCover(ctx, src, sw, sh, w, h) {
    if (!sw || !sh) return;
    var s = Math.max(w / sw, h / sh), dw = sw * s, dh = sh * s;
    ctx.drawImage(src, (w - dw) / 2, (h - dh) / 2, dw, dh);
  }

  /* 默认液态底图：深邃蓝黑底 + 主题色/青/紫/玫瑰大光池。
     平时稳定不动（不烧屏、不费电），但折射和色边极其明显 */
  function paintLiquidMesh(ctx, w, h) {
    var acHex = getComputedStyle(root).getPropertyValue('--ac').trim() || '#4a9eff';
    var ac = hexToRgb01(acHex) || [0.29, 0.62, 1];
    var bg = ctx.createLinearGradient(0, 0, w * 0.3, h);
    bg.addColorStop(0, '#10283b'); bg.addColorStop(0.45, '#0c1a28'); bg.addColorStop(1, '#161527');
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    var pools = [
      [0.18, 0.12, 0.78, ac, 0.85],
      [0.88, 0.26, 0.62, [0.36, 0.85, 0.78], 0.62],
      [0.78, 0.86, 0.78, [0.58, 0.36, 0.95], 0.72],
      [0.14, 0.72, 0.55, [0.96, 0.44, 0.62], 0.42]
    ];
    ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < pools.length; i++) {
      var p = pools[i], cx = p[0] * w, cy = p[1] * h, r = p[2] * Math.max(w, h * 0.55);
      var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, 'rgba(' + Math.round(p[3][0] * 255) + ',' + Math.round(p[3][1] * 255) + ',' + Math.round(p[3][2] * 255) + ',' + p[4] + ')');
      g.addColorStop(0.5, 'rgba(' + Math.round(p[3][0] * 255) + ',' + Math.round(p[3][1] * 255) + ',' + Math.round(p[3][2] * 255) + ',' + (p[4] * 0.3).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function paintWall() {
    if (!wallCtx) return;
    var w = backW, h = backH;
    var hasWall = root.getAttribute('data-wall') === '1';
    var wanim = root.getAttribute('data-wanim');
    var csBody = getComputedStyle(document.body);
    var csWall = getComputedStyle(document.getElementById('wall'));
    var tint = getComputedStyle(root).getPropertyValue('--tint').trim() || 'rgba(78,134,196,.22)';
    var liqBg = getComputedStyle(root).getPropertyValue('--liq-bg') || '';
    liqBg = liqBg.split('var(--tint)').join(tint);

    var sig = [w, h, hasWall, wanim, root.getAttribute('data-theme'), root.getAttribute('data-hue'),
      document.body.style.getPropertyValue('--wall'), tint, csWall.backgroundImage, csBody.backgroundImage].join('|');
    var isVideo = !wanim && hasWall && document.getElementById('wall').classList.contains('vid');
    if (!wallDirty && sig === wallSig && !isVideo) return;
    wallSig = sig;
    wallDirty = false;

    if (isVideo) {
      var vid = document.getElementById('wallVid');
      if (vid && vid.readyState >= 2) {
        wallCtx.fillStyle = '#0b1016'; wallCtx.fillRect(0, 0, w, h);
        drawCover(wallCtx, vid, vid.videoWidth, vid.videoHeight, w, h);
      } else {
        paintLiquidMesh(wallCtx, w, h);
      }
      measureLuma();
      return;
    }

    // 自定义图片壁纸（url(...)）
    var wallBg = document.body.style.getPropertyValue('--wall') || '';
    var urlMatch = !wanim && wallBg.match(/^url\(["']?(.*)["']?\)$/);
    if (hasWall && urlMatch) {
      var key = urlMatch[1].slice(0, 120);
      if (imgCache && imgKey === key && imgCache.complete && imgCache.naturalWidth) {
        wallCtx.drawImage(imgCache, 0, 0, 0, 0); // noop
      }
      if (imgKey !== key) {
        imgKey = key;
        var im = new Image();
        im.onload = function () { if (imgKey === key) { wallDirty = true; invalidate(true); } };
        im.src = urlMatch[1];
        imgCache = im;
      }
      wallCtx.fillStyle = '#0b1016'; wallCtx.fillRect(0, 0, w, h);
      if (imgCache && imgCache.complete && imgCache.naturalWidth) drawCover(wallCtx, imgCache, imgCache.naturalWidth, imgCache.naturalHeight, w, h);
      measureLuma();
      return;
    }

    // 动态壁纸：用 CSS 当前两团光晕的位置重绘（30fps 内足够）
    if (wanim) {
      var baseMap = {
        aurora: ['#06121a', '#081a20', '#0a1020', 'rgba(40,210,180,.55)', 'rgba(120,90,230,.52)'],
        ember:  ['#150b08', '#1b0f0d', '#120a10', 'rgba(255,140,54,.50)', 'rgba(214,48,86,.48)'],
        tide:   ['#061120', '#081428', '#080f22', 'rgba(50,150,255,.50)', 'rgba(70,92,230,.48)']
      }[wanim] || ['#06121a', '#081a20', '#0a1020', 'rgba(40,210,180,.5)', 'rgba(120,90,230,.5)'];
      var lg = wallCtx.createLinearGradient(0, 0, w, h);
      lg.addColorStop(0, baseMap[0]); lg.addColorStop(0.46, baseMap[1]); lg.addColorStop(1, baseMap[2]);
      wallCtx.globalCompositeOperation = 'source-over';
      wallCtx.fillStyle = lg; wallCtx.fillRect(0, 0, w, h);
      var now = performance.now() / 1000;
      var posA = [0.5 + 0.26 * Math.sin(now * 2 * Math.PI / 38), 0.42 + 0.18 * Math.cos(now * 2 * Math.PI / 38)];
      var posB = [0.52 + 0.24 * Math.sin(now * 2 * Math.PI / 47 + 2), 0.58 + 0.18 * Math.cos(now * 2 * Math.PI / 47 + 2)];
      [[posA[0], posA[1], baseMap[3]], [posB[0], posB[1], baseMap[4]]].forEach(function (p) {
        var r = Math.max(w, h) * 0.62;
        var g = wallCtx.createRadialGradient(p[0] * w, p[1] * h, 0, p[0] * w, p[1] * h, r);
        g.addColorStop(0, p[2]); g.addColorStop(1, 'rgba(0,0,0,0)');
        wallCtx.globalCompositeOperation = 'lighter';
        wallCtx.fillStyle = g; wallCtx.fillRect(0, 0, w, h);
      });
      wallCtx.globalCompositeOperation = 'source-over';
      measureLuma();
      return;
    }

    // 静态渐变壁纸（--wall）或主题自带底子（液态 --liq-bg）
    if (hasWall && wallBg && wallBg !== 'none') {
      paintGradientLayers(wallCtx, w, h, wallBg, '#122436');
    } else {
      paintLiquidMesh(wallCtx, w, h);
    }
    measureLuma();
  }

  /* 测平均亮度：背后壁纸很亮时切浅色玻璃配方、深时切深色玻璃配方 */
  function measureLuma() {
    if (!midCanvasCtx && !wallCanvas) return;
    try {
      if (!measureLuma.c) {
        measureLuma.c = document.createElement('canvas');
        measureLuma.c.width = 16; measureLuma.c.height = 16;
        measureLuma.x = measureLuma.c.getContext('2d');
      }
      var x = measureLuma.x;
      x.drawImage(wallCanvas, 0, 0, 16, 16);
      var d = x.getImageData(0, 0, 16, 16).data, sum = 0;
      for (var i = 0; i < 256; i++) sum += (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
      var L = sum / 256;
      var lightNow = wallIsLight ? (L > 0.48) : (L > 0.74);
      if (lightNow !== wallIsLight) {
        wallIsLight = lightNow;
        root.classList.toggle('lg-light', wallIsLight);
      }
    } catch (e) { /* 忽略 */ }
  }

  function uploadWallAndTex() {
    paintWall();
    gl.bindTexture(gl.TEXTURE_2D, texWall);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, wallCanvas);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    buildMips(texWall);

    // texMid level 0 先铺壁纸
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texMid, 0);
    gl.viewport(0, 0, backW, backH);
    gl.disable(gl.BLEND);
    gl.useProgram(P_COPY.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texWall);
    gl.uniform1i(P_COPY.u.t, 0);
    quad(P_COPY);
  }

  function setRecipeUniforms(R, tintArr, tintA) {
    var u = P_GLASS.u, k = backScale, f = function (n, v) { gl.uniform1f(u[n], v); };
    f('uInnerAmt', R.innerAmt); f('uInnerInvH', R.innerInvH);
    f('uOuterAmt', R.outerAmt); f('uOuterInvH', R.outerInvH);
    f('uRefrTh0', -1); f('uRefrTh1', 0); f('uRefrOpacity', R.refrOpacity);
    f('uBlurRadius', R.blurPt * k); gl.uniform4fv(u.uBlurAlpha, R.blurAlpha); gl.uniform4fv(u.uBlurDist, R.blurDist);
    f('uBleedAmt', R.bleedAmt); f('uBleedInvH', R.bleedInvH);
    f('uBleedBlur', R.bleedBlurPt * k); f('uBleedD0', 1); f('uBleedD1', 0);
    f('uBleedOpacity', R.bleedOpacity); gl.uniform2fv(u.uBleedDarken, R.bleedDarken);
    gl.uniform4fv(u.uBleed0, R.bleed[0]); gl.uniform4fv(u.uBleed1, R.bleed[1]); gl.uniform4fv(u.uBleed2, R.bleed[2]);
    f('uShInvR', 1 / R.shadowRadius); f('uShOpacity', R.shadowOpacity); f('uShFaceOpacity', 0.3);
    gl.uniform2f(u.uShOffset, 0, 8); gl.uniform3f(u.uShColor, 0, 0, 0);
    f('uRingOpacity', R.ringOpacity); f('uRingMask', 1); f('uRingRadius', 5); f('uRingStroke', 4);
    gl.uniform2f(u.uRingOffset, 0, 8);
    f('uBFEnabled', R.bfEnabled); f('uBFRadius', R.bfRadiusPt * k);
    f('uBFDarken', R.bfDarken); f('uBFLighten', R.bfLighten); f('uBFNormal', R.bfNormal);
    gl.uniform4fv(u.uFace0, R.face[0]); gl.uniform4fv(u.uFace1, R.face[1]); gl.uniform4fv(u.uFace2, R.face[2]);
    f('uFaceOpacity', 1); f('uLumaComp', R.lumaComp); f('uClampLimit', R.clampLimit);
    f('uKFHeight', 0.5); f('uKFOffset', -0.5); gl.uniform2f(u.uKFDir, 1, 0);
    f('uKFSpread', R.kfSpread); f('uKFAmount', R.kfAmount); f('uKFBias', R.kfBias);
    f('uHL', R.highlight);
    var HM = R.highlight === 2
      ? [[1.3193, -0.047791, -0.0046997, 0.19995], [-0.014198, 1.2852, -0.0047989, 0.19995], [-0.014198, -0.047607, 1.3281, 0.19995]]
      : [[1.1201, -0.18945, -0.018997, 0.14709], [-0.056305, 0.9873, -0.019104, 0.14709], [-0.056305, -0.18933, 1.1572, 0.14709]];
    gl.uniform4fv(u.uHLM0, HM[0]); gl.uniform4fv(u.uHLM1, HM[1]); gl.uniform4fv(u.uHLM2, HM[2]);
    f('uHLOval', R.highlight === 2 ? 0 : 0.5);
    f('uTintA', tintA || 0);
    f('uTintGrow', wallIsLight ? 0.5 : 0);
    if (tintArr) {
      var TM = tintMatrix(tintArr, stylePref !== 'clear' && !wallIsLight);
      gl.uniform4fv(u.uTM0, TM[0]); gl.uniform4fv(u.uTM1, TM[1]); gl.uniform4fv(u.uTM2, TM[2]);
    } else {
      gl.uniform4fv(u.uTM0, [1, 0, 0, 0]); gl.uniform4fv(u.uTM1, [0, 1, 0, 0]); gl.uniform4fv(u.uTM2, [0, 0, 1, 0]);
    }
  }

  var elA = new Float32Array(48), elR = new Float32Array(48), prA = new Float32Array(48), prS = new Float32Array(12);

  /* 画一批玻璃（count 1~12）。isScreen=true 画到屏幕（quad 用屏幕朝向），false 画进 texMid 离屏 */
  function drawBatch(list, style, dark, tintHex, tintA, sourceTex, isScreen, smoothK) {
    var valid = [];
    for (var i = 0; i < list.length && valid.length < 12; i++) {
      var it = list[i];
      if (it.vis && it.rw > 2 && it.rh > 2) valid.push(it);
    }
    if (!valid.length) return;

    var u = P_GLASS.u;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, sourceTex);
    gl.uniform1i(u.tBack, 0);

    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, minSide = 1e9, pressOn = 0, minFade = 1;
    for (var j = 0; j < valid.length; j++) {
      var e = valid[j];
      var cx = e.rx + e.rw / 2, cy = e.ry + e.rh / 2;
      var hw = e.rw / 2, hh = e.rh / 2;
      var rr = Math.min(e.rad, hw, hh);
      elA.set([cx, cy, hw, hh], j * 4);
      elR.set(cornerK(hw, hh, rr), j * 4);
      x0 = Math.min(x0, cx - hw); x1 = Math.max(x1, cx + hw);
      y0 = Math.min(y0, cy - hh); y1 = Math.max(y1, cy + hh);
      minSide = Math.min(minSide, e.baseW || e.rw, e.baseH || e.rh);
      minFade = Math.min(minFade, e.fade);
      var pg = e.pg;
      if (pg.b + pg.g > 1e-4) {
        prA.set([pg.b, pg.g, e.rx + pg.ox * (e.rw / e.baseW), e.ry + pg.oy * (e.rh / e.baseH)], j * 4);
        prS[j] = 0.36 * Math.max(8, Math.min(e.baseW, e.baseH)) * pg.gs;
        pressOn = 1;
      } else {
        prA.set([0, 0, 0, 0], j * 4); prS[j] = 1;
      }
    }
    var R = recipe(style, dark, minSide);
    gl.uniform4fv(u.uPr, prA); gl.uniform1fv(u.uPrS, prS); gl.uniform1i(u.uPrOn, pressOn);
    gl.uniform1f(u.uFade, minFade * uiop);
    gl.uniform4f(u.uCap, x0, y0, x1, y1);
    gl.uniform1f(u.uCapOn, style === 'clear' ? 1 : 0);
    gl.uniform1i(u.uCount, valid.length);
    gl.uniform4fv(u.uEl, elA); gl.uniform4fv(u.uElR, elR);
    gl.uniform1f(u.uK, valid.length > 1 ? (smoothK || 0) : 0);
    setRecipeUniforms(R, tintHex ? hexToRgb01(tintHex) : null, tintHex ? (tintA || 0.2) : 0);

    var pad = 12 + 4 * R.shadowRadius;
    var xa = (x0 - pad) / W, xb = (x1 + pad) / W;
    var yaTop = (y0 - pad) / H, ybBot = (y1 + pad) / H;
    if (isScreen) quad(P_GLASS, xa, 1 - ybBot, xb, 1 - yaTop);
    else quad(P_GLASS, xa, yaTop, xb, ybBot);
  }

  /* ==================== DOM 采集与状态 ==================== */
  function isActive() {
    return root.getAttribute('data-theme') === 'liquid' && root.getAttribute('data-perf') !== 'eco' && ok;
  }

  function ensureItem(el, tier, groupKey) {
    var st = el._kbLg;
    if (!st || st.el !== el) {
      st = el._kbLg = {
        el: el, tier: tier, groupKey: groupKey,
        rx: 0, ry: 0, rw: 0, rh: 0, rad: 18, baseW: 100, baseH: 60, vis: false,
        pr: spring(PRESS.down[0], PRESS.down[1], 1),
        pg: { b: 0, g: 0, gs: 1, ox: 0, oy: 0, down: false },
        fade: 1, tint: null, tintA: 0, rad0: 22
      };
      if (el.classList && el.classList.contains('mod') && typeof MutationObserver !== 'undefined') {
        var modObs = new MutationObserver(function () {
          if (gesturePause) return;
          dirtyDraw = true;
          idleCheckLeft = Math.max(idleCheckLeft, 14);
          invalidate(false);
        });
        modObs.observe(el, { attributes: true, attributeFilter: ['style', 'class'] });
      }
    } else {
      st.tier = tier; st.groupKey = groupKey;
    }
    return st;
  }

  function collectRects() {
    var csRoot = getComputedStyle(root);
    var opRaw = parseFloat(csRoot.getPropertyValue('--uiop'));
    uiop = isNaN(opRaw) ? 1 : clamp(opRaw, 0, 1);

    var seen = {}, outT0 = [], outT1 = [], outBtn = [], modOfBtn = {};
    var i, els, el, st, r, cs;

    // 外层模块卡（顶栏按钮如果直接浮在壁纸上也归第 0 层）
    els = document.querySelectorAll('#grid > .mod');
    for (i = 0; i < els.length; i++) {
      el = els[i];
      r = el.getBoundingClientRect();
      var show = r.width > 4 && r.height > 4 && r.bottom > -40 && r.top < H + 40 && r.right > -40 && r.left < W + 40;
      cs = null;
      if (show) {
        cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.02) show = false;
      }
      st = ensureItem(el, 0, 'mod');
      st.vis = show; st.rx = r.left; st.ry = r.top; st.rw = r.width; st.rh = r.height;
      st.baseW = r.width; st.baseH = r.height;
      st.rad0 = cs ? (parseFloat(cs.borderTopLeftRadius) || 22) : 22;
      st.rad = st.rad0;
      st.fade = 1; st.tint = null; st.tintA = 0;
      if (show) { outT0.push(st); seen[el.__kbId || (el.__kbId = Math.random())] = 1; }
    }

    // 顶栏胶囊按钮：直接浮在壁纸上 → 第 0 层
    els = document.querySelectorAll('#bar .chip');
    for (i = 0; i < els.length; i++) {
      el = els[i]; r = el.getBoundingClientRect();
      cs = getComputedStyle(el);
      if (r.width > 4 && r.height > 4 && cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) >= 0.02) {
        st = ensureItem(el, 0, 'bar');
        st.vis = true; st.rx = r.left; st.ry = r.top; st.rw = r.width; st.rh = r.height;
        st.baseW = r.width; st.baseH = r.height; st.rad = r.height / 2;
        st.fade = 1; st.tint = null; st.tintA = 0;
        outT0.push(st);
      } else if (el._kbLg) el._kbLg.vis = false;
    }

    // 动作条内部按键：压在模块卡上面 → 第 1 层，折射「壁纸 + 模块卡」
    els = document.querySelectorAll('#grid > .mod .act');
    for (i = 0; i < els.length; i++) {
      el = els[i];
      if (el.classList.contains('add')) { if (el._kbLg) el._kbLg.vis = false; continue; }
      r = el.getBoundingClientRect();
      cs = getComputedStyle(el);
      if (r.width > 6 && r.height > 6 && cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) >= 0.02) {
        var mod = el.closest('.mod');
        var gid = mod ? (mod.dataset.id || '') : '';
        st = ensureItem(el, 1, 'act:' + gid);
        st.vis = true; st.rx = r.left; st.ry = r.top; st.rw = r.width; st.rh = r.height;
        st.baseW = r.width; st.baseH = r.height; st.rad0 = r.height / 2; st.rad = Math.min(r.height / 2, 14);
        st.fade = 1;
        st.tint = el.classList.contains('on') ? (csRoot.getPropertyValue('--ac').trim() || '#4a9eff') : null;
        st.tintA = st.tint ? 0.24 : 0;
        outBtn.push(st);
      } else if (el._kbLg) el._kbLg.vis = false;
    }
    return { t0: outT0, b: outBtn };
  }

  function allItemsLive(list) {
    var all = [], i;
    for (i = 0; i < list.t0.length; i++) all.push(list.t0[i]);
    for (i = 0; i < list.b.length; i++) all.push(list.b[i]);
    return all;
  }

  function frame(now) {
    rafOn = false;
    rafId = null;
    if (!ok || gesturePause) return;
    var dt = Math.min(0.05, Math.max(0.001, (now - (lastT || now)) / 1000));
    lastT = now;

    var active = isActive();
    root.setAttribute('data-lg-gl', active ? '1' : '0');
    root.setAttribute('data-lgstyle', stylePref);
    if (!active) { rafOn = false; return; }

    // 限帧：按 ~30fps 推进弹簧/核对位置；拖动中早被 gesturePause 直接拦掉
    if (!wallDirty && now - lastDrawT < 28) {
      if (idleCheckLeft > 0) idleCheckLeft--;
      if (idleCheckLeft > 0) scheduleRaf();
      return;
    }
    lastDrawT = now;

    var liveList = collectRects();
    var all = allItemsLive(liveList), i;
    var animating = false;
    for (i = 0; i < all.length; i++) {
      var e = all[i];
      stepSpring(e.pr, dt);
      if (!springSettled(e.pr)) animating = true;
      else { e.pr.x = e.pr.t; e.pr.v = 0; }
      var pg = e.pg;
      var ease = function (x, t, tau) { return x + (t - x) * (1 - Math.exp(-dt / tau)); };
      if (pg.down) { pg.b = ease(pg.b, PGLOW.b, PGLOW.bIn); pg.g = ease(pg.g, PGLOW.g, PGLOW.gIn); }
      else { pg.b = ease(pg.b, 0, PGLOW.bOut); pg.g = ease(pg.g, 0, PGLOW.gOut); pg.gs = ease(pg.gs, PGLOW.grow, PGLOW.growT); }
      if (pg.b < 1e-4 && pg.g < 1e-4) { pg.b = 0; pg.g = 0; pg.gs = 1; }
      else animating = true;
      e.rw = Math.max(1, e.baseW * e.pr.x);
      e.rh = Math.max(1, e.baseH * e.pr.x);
    }

    var sigParts = [];
    for (i = 0; i < all.length; i++) {
      var e2 = all[i];
      if (e2.vis) {
        var r0 = e2.el.getBoundingClientRect();
        var cx = r0.left + r0.width / 2, cy = r0.top + r0.height / 2;
        e2.rx = cx - e2.rw / 2; e2.ry = cy - e2.rh / 2;
        e2.rad = (e2.tier === 1 ? Math.min(e2.rh / 2, 14) : (e2.groupKey === 'bar' ? e2.rh / 2 : (e2.rad0 || 22)));
      }
      sigParts.push(e2.vis ? [Math.round(e2.rx), Math.round(e2.ry), Math.round(e2.baseW), Math.round(e2.baseH)].join(',') : '0');
    }
    var sig = sigParts.join('|');
    var sigChanged = (sig !== lastRectSig);
    if (sigChanged) { lastRectSig = sig; idleCheckLeft = Math.max(idleCheckLeft, 18); }

    var wanim = root.getAttribute('data-wanim'), hasWall = root.getAttribute('data-wall') === '1';
    var wallMoving = !document.hidden && (wanim || (hasWall && document.getElementById('wall').classList.contains('vid')));
    var wallNeeds = false;
    if (wallDirty) wallNeeds = true;
    else if (wallMoving && (!frame.lastWallT || now - frame.lastWallT > 42)) { wallNeeds = true; frame.lastWallT = now; }
    if (wallNeeds) { uploadWallAndTex(); idleCheckLeft = Math.max(idleCheckLeft, 2); }

    if (wallNeeds || dirtyDraw || sigChanged || animating) {
      render(liveList);
      dirtyDraw = false;
    }

    if (idleCheckLeft > 0) idleCheckLeft--;
    if (!document.hidden && (animating || wallNeeds || wallMoving || idleCheckLeft > 0)) scheduleRaf();
  }

  function scheduleRaf() {
    if (rafOn || gesturePause) return;
    rafOn = true;
    lastT = lastT || performance.now();
    rafId = requestAnimationFrame(frame);
  }

  function invalidate(alsoWall) {
    if (alsoWall) wallDirty = true;
    dirtyDraw = true;
    if (gesturePause) return;
    idleCheckLeft = Math.max(idleCheckLeft, 18);
    if (ok) scheduleRaf();
  }

  function drawT0Items(liveList, sourceTex, isScreen) {
    // 外层模块逐块画（精确超圆角、紧凑包围盒省像素）；顶栏胶囊单独画，按下某颗时整组相融
    var mods = [], chips = [], i, e;
    for (i = 0; i < liveList.t0.length; i++) {
      e = liveList.t0[i];
      if (!e.vis) continue;
      if (e.groupKey === 'bar') chips.push(e); else mods.push(e);
    }
    var dark = !wallIsLight, st = stylePref;
    for (i = 0; i < mods.length; i++) {
      var m = mods[i];
      drawBatch([m], st, dark, null, 0, sourceTex, isScreen, 0);
    }
    var chipPressed = chips.some(function (c) { return c.pg.down || c.pg.g > 0.04; });
    if (chipPressed && chips.length > 1) {
      drawBatch(chips, 'clear', dark, null, 0, sourceTex, isScreen, 12);
    } else {
      for (i = 0; i < chips.length; i++) drawBatch([chips[i]], 'clear', dark, null, 0, sourceTex, isScreen, 0);
    }
  }

  function drawBtnItems(liveList, sourceTex, isScreen) {
    var dark = !wallIsLight, groups = {}, order = [], i;
    for (i = 0; i < liveList.b.length; i++) {
      var e = liveList.b[i];
      if (!e.vis) continue;
      if (!groups[e.groupKey]) { groups[e.groupKey] = []; order.push(e.groupKey); }
      groups[e.groupKey].push(e);
    }
    for (var g = 0; g < order.length; g++) {
      var list = groups[order[g]];
      var pressed = list.some(function (c) { return c.pg.down || c.pg.g > 0.04; });
      if (pressed && list.length > 1) {
        // 按下一颗时与同行相邻按钮短暂相融；取组内第一个染色作为这组主题染
        var ft = null;
        for (var k = 0; k < list.length; k++) if (list[k].tint) { ft = list[k].tint; break; }
        drawBatch(list, 'clear', dark, ft, ft ? 0.2 : 0, sourceTex, isScreen, 14);
      } else {
        for (i = 0; i < list.length; i++) {
          var b = list[i];
          drawBatch([b], 'clear', dark, b.tint, b.tintA, sourceTex, isScreen, 0);
        }
      }
    }
  }

  function render(liveList) {
    // Pass 1：在离屏纹理 texMid 上画好「壁纸 + 外层玻璃」，生成 mip 链供内层按钮折射。
    // 每帧必须先用干净壁纸重铺 texMid level 0，否则上一帧的玻璃会残留叠亮。
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texMid, 0);
    gl.viewport(0, 0, backW, backH);
    gl.disable(gl.BLEND);
    gl.useProgram(P_COPY.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texWall);
    gl.uniform1i(P_COPY.u.t, 0);
    quad(P_COPY);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(P_GLASS.p);
    var u = P_GLASS.u;
    gl.uniform2f(u.uRes, backW, backH); gl.uniform1f(u.uDpr, backScale); gl.uniform1f(u.uFlip, 0);
    gl.uniform1f(u.uScroll, 0); gl.uniform2f(u.uBackSize, backW, backH); gl.uniform1f(u.uBackScale, backScale);
    drawT0Items(liveList, texWall, false);
    buildMips(texMid);

    // Pass 2：画到屏幕透明画布 #lglass
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(P_GLASS.p);
    gl.uniform2f(u.uRes, canvas.width, canvas.height); gl.uniform1f(u.uDpr, canvas.width / W); gl.uniform1f(u.uFlip, 1);
    gl.uniform1f(u.uScroll, 0); gl.uniform2f(u.uBackSize, backW, backH); gl.uniform1f(u.uBackScale, backScale);
    drawT0Items(liveList, texWall, true);
    drawBtnItems(liveList, texMid, true);
    gl.disable(gl.BLEND);
  }

  /* ==================== 按压交互 ==================== */
  function pressTarget(e) {
    var t = e.target;
    if (!t || !t.closest) return null;
    if (document.body.classList.contains('editing')) return null;
    if (t.closest('.mod-hand, .mod-colorwheel, .mod-colorbars, .mod-colorpicker')) return null;
    var act = t.closest('#grid > .mod .act');
    if (act && !act.classList.contains('add')) return { el: act, full: true };
    var chip = t.closest('#bar .chip');
    if (chip && !chip.classList.contains('off')) return { el: chip, full: true };
    var mod = t.closest('#grid > .mod');
    if (mod) return { el: mod, full: false };
    return null;
  }

  var activePress = {};
  function onDown(e) {
    var t0 = e.target;
    if (t0 && t0.closest && t0.closest('.mod-hand, .mod-colorwheel, .mod-colorbars, .mod-colorpicker')) {
      gesturePause = true;
      if (rafId != null) { try { cancelAnimationFrame(rafId); } catch (e0) {} rafId = null; }
      rafOn = false;
      return;
    }
    if (!isActive()) return;
    var tg = pressTarget(e);
    if (!tg) return;
    var el = tg.el, st = ensureItem(el, tg.full ? 1 : 0, 'press');
    if (tg.full) {
      st.pr.t = PRESS.scale; st.pr.w = PRESS.down[0]; st.pr.z = PRESS.down[1];
    }
    var r = el.getBoundingClientRect();
    st.pg.ox = (e.clientX != null ? e.clientX : r.left + r.width / 2) - r.left;
    st.pg.oy = (e.clientY != null ? e.clientY : r.top + r.height / 2) - r.top;
    st.pg.gs = 1; st.pg.down = true;
    var key = e.pointerId != null ? e.pointerId : 'm';
    activePress[key] = st;
    invalidate(false);
  }

  function onMove(e) {
    if (!isActive()) return;
    var key = e.pointerId != null ? e.pointerId : 'm';
    var st = activePress[key];
    if (!st || !st.pg.down) return;
    var r = st.el.getBoundingClientRect();
    st.pg.ox = (e.clientX != null ? e.clientX : st.pg.ox) - r.left;
    st.pg.oy = (e.clientY != null ? e.clientY : st.pg.oy) - r.top;
    invalidate(false);
  }

  function onUp(e) {
    if (gesturePause) {
      gesturePause = false;
      dirtyDraw = true;
      idleCheckLeft = Math.max(idleCheckLeft, 6);
      invalidate(false);
    }
    var key = e.pointerId != null ? e.pointerId : 'm';
    var st = activePress[key];
    if (!st) return;
    delete activePress[key];
    st.pg.down = false;
    st.pr.t = 1; st.pr.w = PRESS.up[0]; st.pr.z = PRESS.up[1];
    invalidate(false);
  }

  /* ==================== 初始化与联动 ==================== */
  function init() {
    if (inited) return;
    inited = true;
    try { localStorage.setItem(STYLE_KEY, 'clear'); } catch (e) { /* 忽略 */ }
    root.setAttribute('data-lgstyle', 'clear');

    var wallEl = document.getElementById('wall');
    if (!wallCanvas && wallEl) {
      wallCanvas = document.createElement('canvas');
      wallCanvas.id = 'wallGlassBg';
      wallCanvas.setAttribute('aria-hidden', 'true');
      wallEl.appendChild(wallCanvas);
      wallCtx = wallCanvas.getContext('2d');
    }

    canvas = document.createElement('canvas');
    canvas.id = 'lglass';
    canvas.setAttribute('aria-hidden', 'true');
    if (wallEl && wallEl.parentNode) wallEl.parentNode.insertBefore(canvas, wallEl.nextSibling);
    else document.body.insertBefore(canvas, document.body.firstChild);

    try {
      gl = canvas.getContext('webgl2', {
        alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
        preserveDrawingBuffer: true, powerPreference: 'low-power'
      });
      if (!gl) throw new Error('no webgl2');
      P_COPY = program(COPY_FS); P_DOWN = program(DOWN_FS); P_GLASS = program(GLASS_FS);
      vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      fbo = gl.createFramebuffer();
      ok = true;
      resize();
    } catch (err) {
      ok = false;
      if (canvas) canvas.style.display = 'none';
      root.setAttribute('data-lg-gl', '0');
    }

    document.addEventListener('pointerdown', onDown, { passive: true, capture: true });
    window.addEventListener('pointermove', onMove, { passive: true, capture: true });
    window.addEventListener('pointerup', onUp, { passive: true, capture: true });
    window.addEventListener('pointercancel', onUp, { passive: true, capture: true });
    window.addEventListener('blur', function () {
      Object.keys(activePress).forEach(function (k) { activePress[k].pg.down = false; activePress[k].pr.t = 1; });
      activePress = {};
      invalidate(false);
    });
    window.addEventListener('resize', function () { resize(); }, { passive: true });
    document.addEventListener('scroll', function () { invalidate(false); }, { passive: true, capture: true });

    // 监听根属性（主题、壁纸、色相、省电档、不透明度）变化，自动刷新材质
    try {
      var mo = new MutationObserver(function () { wallDirty = true; invalidate(false); });
      mo.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-hue', 'data-wall', 'data-wanim', 'data-perf', 'data-uiop', 'data-ciop', 'style'] });
      var moBody = new MutationObserver(function () { invalidate(false); });
      moBody.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-mode'] });
    } catch (e) { /* 忽略 */ }

    // DOM 变动（比如模块重排、开关设置页）后连续几帧核对位置，保证 CSS 过渡时玻璃不脱节
    try {
      var gridEl = document.getElementById('grid');
      if (gridEl) {
        var moGrid = new MutationObserver(function () { if (gesturePause) return; dirtyDraw = true; invalidate(false); });
        moGrid.observe(gridEl, { childList: true, attributes: true, attributeFilter: ['class', 'style'] });
      }
      var barRight = document.querySelector('#bar .bar-right');
      if (barRight) {
        var moBar = new MutationObserver(function () { if (gesturePause) return; dirtyDraw = true; invalidate(false); });
        moBar.observe(barRight, { childList: true, attributes: true, attributeFilter: ['class', 'style'] });
      }
    } catch (e) { /* 忽略 */ }

    document.addEventListener('visibilitychange', function () { if (!document.hidden) invalidate(true); });
    invalidate(true);
  }

  window.KB = window.KB || {};
  KB.lglass = {
    supported: function () { return ok; },
    active: isActive,
    isPaused: function () { return gesturePause; },
    style: function () { return stylePref; },
    setStyle: function () {
      stylePref = 'clear';
      try { localStorage.setItem(STYLE_KEY, 'clear'); } catch (e) { /* 忽略 */ }
      root.setAttribute('data-lgstyle', 'clear');
      invalidate(true);
    },
    refresh: function () { invalidate(true); },
    version: '1.0'
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
