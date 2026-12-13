precision highp float;

varying vec2 vUv;

uniform float uTime;
uniform vec2 uResolution;
uniform vec3 uCameraPos;
uniform vec3 uCameraForward;
uniform vec3 uCameraRight;
uniform vec3 uCameraUp;
uniform float uTanHalfFov;
uniform float uAspect;

uniform float uMass;
uniform mat3 uDiskRot;
uniform mat3 uInvDiskRot;
uniform float uDopplerIntensity;
uniform float uShowGrid;

const float PI = 3.14159265359;
const int MAX_STEPS = 190;

float ign(vec2 p) {
  vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
  return fract(magic.z * fract(dot(p, magic.xy)));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 hash32(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yzz) * p3.zyx);
}

vec4 permute(vec4 x) {
  return mod(((x * 34.0) + 1.0) * x, 289.0);
}

float snoise3(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);

  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);

  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;

  i = mod(i, 289.0);
  vec4 p = permute(permute(permute(
    i.z + vec4(0.0, i1.z, i2.z, 1.0))
    + i.y + vec4(0.0, i1.y, i2.y, 1.0))
    + i.x + vec4(0.0, i1.x, i2.x, 1.0));

  float n_ = 1.0 / 7.0;
  vec3 ns = n_ * D.wyz - D.xzx;

  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);

  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);

  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);

  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));

  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);

  vec4 norm = inversesqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;

  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 0.5 + 21.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

float fbm3(vec3 p) {
  float value = 0.0;
  float amp = 0.52;
  for (int i = 0; i < 3; i++) {
    value += amp * snoise3(p);
    p = p * 2.15 + vec3(11.3, 5.7, 17.9);
    amp *= 0.48;
  }
  return value;
}

vec3 blackbodyLinear(float kelvin) {
  float temp = clamp(kelvin, 900.0, 28000.0) / 100.0;
  vec3 srgb;

  if (temp <= 66.0) {
    srgb.r = 1.0;
    srgb.g = clamp((99.4708025861 * log(max(temp, 1.0)) - 161.1195681661) / 255.0, 0.0, 1.0);
    if (temp <= 19.0) {
      srgb.b = 0.0;
    } else {
      srgb.b = clamp((138.5177312231 * log(temp - 10.0) - 305.0447927307) / 255.0, 0.0, 1.0);
    }
  } else {
    float t60 = temp - 60.0;
    srgb.r = clamp(329.698727446 * pow(t60, -0.1332047592) / 255.0, 0.0, 1.0);
    srgb.g = clamp(288.1221695283 * pow(t60, -0.0755148492) / 255.0, 0.0, 1.0);
    srgb.b = 1.0;
  }

  float coolTail = smoothstep(900.0, 1850.0, kelvin);
  vec3 ember = vec3(0.66, 0.11, 0.015);
  srgb = mix(ember, srgb, coolTail);

  return pow(max(srgb, vec3(0.0)), vec3(2.2));
}

float diskMaxHalfHeight(float r, float rs) {
  return rs * (0.12 + 0.075 * sqrt(max(r / rs, 0.25)));
}

vec2 rot2(vec2 p, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

void evaluateDiskSample(
  vec3 worldPos,
  vec3 dPos,
  vec3 vel,
  float rs,
  float f0,
  float rInner,
  float rISCO,
  float rOuter,
  float ds,
  inout vec3 accumRadiance,
  inout float transmittance
) {
  float rho = length(dPos.xz);
  if (rho < rInner || rho > rOuter) return;

  float halfH = diskMaxHalfHeight(rho, rs);
  float yNorm = dPos.y / halfH;
  if (abs(yNorm) > 2.1) return;

  float vertProfile = exp(-yNorm * yNorm * 2.5);

  float innerRise = smoothstep(rInner, rISCO * 1.03, rho);
  float outerFade = 1.0 - smoothstep(rOuter * 0.62, rOuter, rho);
  float radialPow = pow(clamp(rISCO / max(rho, rISCO * 0.9), 0.0, 1.35), 1.48);
  float envelope = vertProfile * innerRise * outerFade * radialPow;
  if (envelope < 0.004) return;

  float cycle = 16.0;
  float p0 = fract(uTime / cycle);
  float p1 = fract(uTime / cycle + 0.5);
  float w0 = 1.0 - abs(2.0 * p0 - 1.0);
  float w1 = 1.0 - w0;

  float omega = 1.35 * pow(max(rho / rs, 1.5), -1.5);
  float baseAngle = -uTime * 0.075 * sqrt(2.0 / max(rs, 0.5));
  float spiralTwist = 1.65 * log(max(rho / rs, 1.0));

  float freq = 1.15 / max(rs * 0.5, 0.5);
  float turb;
  if (w0 > 0.92) {
    float ang0 = baseAngle - omega * (p0 - 0.5) * cycle + spiralTwist;
    vec2 xz0 = rot2(dPos.xz, ang0);
    turb = fbm3(vec3(xz0.x * freq, dPos.y * 3.0 * freq, xz0.y * freq));
  } else if (w1 > 0.92) {
    float ang1 = baseAngle - omega * (p1 - 0.5) * cycle + spiralTwist;
    vec2 xz1 = rot2(dPos.xz, ang1);
    turb = fbm3(vec3(xz1.x * freq, dPos.y * 3.0 * freq, xz1.y * freq));
  } else {
    float ang0 = baseAngle - omega * (p0 - 0.5) * cycle + spiralTwist;
    float ang1 = baseAngle - omega * (p1 - 0.5) * cycle + spiralTwist;
    vec2 xz0 = rot2(dPos.xz, ang0);
    vec2 xz1 = rot2(dPos.xz, ang1);
    float turb0 = fbm3(vec3(xz0.x * freq, dPos.y * 3.0 * freq, xz0.y * freq));
    float turb1 = fbm3(vec3(xz1.x * freq, dPos.y * 3.0 * freq, xz1.y * freq));
    turb = w0 * turb0 + w1 * turb1;
  }

  float ringSignal = 0.5 + 0.5 * sin(rho / rs * 9.5 + turb * 5.2);
  float fineRing = 0.5 + 0.5 * sin(rho / rs * 22.0 - turb * 4.0);
  float structure = smoothstep(0.18, 0.86, turb * 0.70 + ringSignal * 0.24 + fineRing * 0.14);

  float iscoPeak = exp(-pow((rho - rISCO * 1.03) / (0.36 * rs), 2.0)) * 0.65;
  float density = envelope * (0.24 + 1.48 * structure + iscoPeak);
  if (density < 0.004) return;

  float vOrb = sqrt(clamp(rs / max(2.0 * (rho - rs), 0.15 * rs), 0.0, 0.72));
  float beta = clamp(vOrb * uDopplerIntensity, 0.0, 0.86);
  float gamma = inversesqrt(max(1.0 - beta * beta, 1e-4));

  vec3 diskTangent = normalize(vec3(dPos.z, 0.0, -dPos.x));
  vec3 worldTangent = uDiskRot * diskTangent;

  float r = length(worldPos);
  vec3 er = worldPos / max(r, 1e-5);
  float vr = dot(vel, er);
  vec3 vPerp = vel - vr * er;
  float fLocal = sqrt(max(1e-4, 1.0 - rs / max(r, rs * 1.002)));
  vec3 kLocal = normalize(vr * er + fLocal * vPerp);

  float mu = dot(worldTangent, -kLocal);
  float doppler = 1.0 / (gamma * max(1.0 - beta * mu, 0.14));
  float gGrav = fLocal / max(f0, 0.08);
  float g = clamp(gGrav * doppler, 0.24, 1.90);

  float tEmit = 5400.0 * pow(clamp(rISCO / max(rho, rISCO * 0.9), 0.0, 1.25), 0.76);
  tEmit *= (0.76 + 0.46 * structure + 0.28 * iscoPeak);

  float tObs = tEmit * g;
  vec3 color = blackbodyLinear(tObs);

  float beaming = pow(g, 2.55);
  float sigmaT = (0.76 / max(rs * 0.5, 0.5)) * density;
  float stepAlpha = 1.0 - exp(-sigmaT * ds);

  vec3 sourceRadiance = color * (beaming * (1.28 + 0.85 * iscoPeak));
  accumRadiance += transmittance * sourceRadiance * stepAlpha;
  transmittance *= (1.0 - stepAlpha);
}

vec3 geodesicAccel(vec3 p, float accelConst) {
  float r2 = dot(p, p);
  float invR = inversesqrt(max(r2, 1e-6));
  float invR2 = invR * invR;
  float invR5 = invR2 * invR2 * invR;
  return p * (accelConst * invR5);
}

vec3 starLayer(vec2 uv, float scale, float densityThreshold, float brightness, vec2 gradScale) {
  vec2 grid = uv * scale;
  vec2 id = floor(grid);
  vec2 f = fract(grid);

  vec3 rnd = hash32(id + scale * 0.37);
  if (rnd.x < densityThreshold) return vec3(0.0);

  vec2 center = vec2(0.22) + 0.56 * rnd.yz;
  vec2 delta = f - center;

  float dist = length(delta);
  float mag = clamp(length(gradScale) * scale, 0.008, 0.14);
  float radius = mix(0.025, 0.072, hash12(id + 19.3)) + 0.35 * mag;

  float core = exp(-pow(dist / max(radius * 0.42, 0.006), 2.0));
  float halo = exp(-dist / max(radius * 1.15, 0.015)) * 0.25;
  float starIntensity = (core + halo) * smoothstep(0.18, 0.04, dist);

  float tempHash = hash12(id * 3.17 + 7.1);
  float starKelvin = mix(3400.0, 12800.0, pow(tempHash, 1.35));
  vec3 starCol = blackbodyLinear(starKelvin);

  float lum = pow((rnd.x - densityThreshold) / (1.0 - densityThreshold), 2.4);
  return starCol * starIntensity * brightness * (0.25 + 1.85 * lum);
}

vec3 sampleSky(vec3 dir, float showGrid, vec2 gradHint) {
  vec3 d = normalize(dir);

  vec3 galNormal = normalize(vec3(0.32, 0.86, -0.39));
  vec3 galU = normalize(cross(galNormal, vec3(0.0, 0.0, 1.0)));
  vec3 galV = cross(galNormal, galU);

  float lat = dot(d, galNormal);
  float lon = atan(dot(d, galV), dot(d, galU));

  float bandProfile = exp(-pow(lat / 0.19, 2.0));
  float coreBulge = exp(-pow(lat / 0.28, 2.0)) * (0.45 + 0.55 * pow(0.5 + 0.5 * cos(lon - 0.8), 2.2));

  vec3 milkyWay = vec3(0.0);
  if (bandProfile > 0.015 || coreBulge > 0.015) {
    float mwCloud = fbm3(d * 3.4 + vec3(1.2, -2.5, 0.7));
    float mwDetail = fbm3(d * 9.5 + vec3(-4.1, 3.3, 2.8));
    float dustLane = smoothstep(0.42, 0.72, mwDetail) * exp(-pow(lat / 0.065, 2.0));

    vec3 mwCool = vec3(0.014, 0.022, 0.042);
    vec3 mwWarm = vec3(0.045, 0.032, 0.022);
    milkyWay = mix(mwCool, mwWarm, coreBulge * 0.75) * (bandProfile * 0.55 + coreBulge * 0.75) * (0.35 + 1.25 * mwCloud);
    milkyWay *= (1.0 - 0.72 * dustLane);
  }

  vec3 sky = vec3(0.0018, 0.0024, 0.0042) + milkyWay;

  vec3 ad = abs(d);
  vec2 faceUv;
  float faceId;
  if (ad.x >= ad.y && ad.x >= ad.z) {
    faceUv = d.yz / ad.x;
    faceId = d.x > 0.0 ? 0.0 : 1.0;
  } else if (ad.y >= ad.x && ad.y >= ad.z) {
    faceUv = d.xz / ad.y;
    faceId = d.y > 0.0 ? 2.0 : 3.0;
  } else {
    faceUv = d.xy / ad.z;
    faceId = d.z > 0.0 ? 4.0 : 5.0;
  }
  vec2 angUv = atan(faceUv) * (2.0 / PI) + vec2(faceId * 13.0, faceId * 7.0);

  float bandBoost = 0.045 * bandProfile;
  sky += starLayer(angUv, 34.0, 0.945 - bandBoost * 0.2, 1.85, gradHint);
  sky += starLayer(angUv + vec2(4.3, 9.1), 82.0, 0.905 - bandBoost * 0.5, 0.90, gradHint);
  sky += starLayer(angUv + vec2(17.7, 2.9), 185.0, 0.86 - bandBoost, 0.40, gradHint);

  if (showGrid > 0.5) {
    float theta = acos(clamp(d.y, -1.0, 1.0));
    float phi = atan(d.z, d.x);
    float sinTheta = sin(theta);

    float mWave = abs(sin(12.0 * phi));
    float pWave = abs(sin(12.0 * theta));

    float dm = clamp(length(gradHint) * 18.0, 0.008, 0.35);
    float dp = clamp(length(gradHint) * 18.0, 0.008, 0.35);

    float meridianLine = (1.0 - smoothstep(0.0, dm, mWave)) * smoothstep(0.05, 0.20, sinTheta);
    float parallelLine = 1.0 - smoothstep(0.0, dp, pWave);

    float eqWave = abs(d.y);
    float eqLine = 1.0 - smoothstep(0.0, dm * 0.22, eqWave);

    float primeWave = min(abs(d.x), abs(d.z));
    float primeLine = (1.0 - smoothstep(0.0, dm * 0.22, primeWave)) * smoothstep(0.05, 0.20, sinTheta);

    float minorGrid = clamp(max(meridianLine, parallelLine), 0.0, 1.0);
    float majorGrid = clamp(max(eqLine, primeLine), 0.0, 1.0);

    // Fade sub-pixel grid Moire smoothly right at the critical curve divergence
    float moireFade = 1.0 - smoothstep(0.05, 0.25, length(gradHint));
    vec3 minorCol = vec3(0.11, 0.34, 0.44);
    vec3 majorCol = vec3(0.24, 0.68, 0.84);
    sky += (minorCol * minorGrid * 0.42 + majorCol * majorGrid * 0.72) * moireFade;
  }

  return sky;
}

vec3 rayDirFromNdc(vec2 ndc) {
  return normalize(
    uCameraForward +
    ndc.x * uAspect * uTanHalfFov * uCameraRight +
    ndc.y * uTanHalfFov * uCameraUp
  );
}

vec3 traceGeodesic(
  vec3 rayDir,
  float dither,
  float rs,
  float rISCO,
  float rInner,
  float rOuter,
  float f0,
  float escapeRadius,
  out vec3 outExitVel,
  out float outTransmittance,
  out bool outEscaped,
  out float outImpactB
) {
  vec3 pos = uCameraPos;
  float r0 = length(pos);
  vec3 er0 = pos / max(r0, 1e-5);

  float dr = dot(rayDir, er0);
  vec3 dPerp = rayDir - dr * er0;
  vec3 vel = dr * er0 + dPerp / f0;

  vec3 bVec = cross(pos, vel);
  float b2 = dot(bVec, bVec);
  outImpactB = sqrt(b2);
  float accelConst = -1.5 * rs * b2;

  vec3 accumRadiance = vec3(0.0);
  float transmittance = 1.0;
  bool hitHorizon = false;
  float minR = r0;

  for (int i = 0; i < MAX_STEPS; i++) {
    float r = length(pos);
    minR = min(minR, r);

    if (r <= rs * 1.004) {
      hitHorizon = true;
      break;
    }

    if (r > escapeRadius && dot(pos, vel) > 0.0) {
      break;
    }

    float h = clamp(0.072 * (r - 0.54 * rs), 0.028 * rs, 1.25 * rs);

    vec3 dp0 = uInvDiskRot * pos;
    float localMaxH = diskMaxHalfHeight(max(r, rInner), rs) * 2.1;
    if (r > rOuter * 1.12 && dot(pos, vel) > 0.0) {
      h = clamp(0.30 * r, 0.6 * rs, 10.0 * rs);
    } else if (r < rOuter * 1.06 && abs(dp0.y) < localMaxH * 1.5) {
      // Finer step near inner ISCO & photon sphere, slightly larger in outer disk
      h = min(h, r < 4.2 * rs ? 0.14 * rs : 0.22 * rs);
    }

    vec3 k1x = vel;
    vec3 k1v = geodesicAccel(pos, accelConst);

    vec3 p2 = pos + 0.5 * h * k1x;
    vec3 k2x = vel + 0.5 * h * k1v;
    vec3 k2v = geodesicAccel(p2, accelConst);

    vec3 p3 = pos + 0.5 * h * k2x;
    vec3 k3x = vel + 0.5 * h * k2v;
    vec3 k3v = geodesicAccel(p3, accelConst);

    vec3 p4 = pos + h * k3x;
    vec3 k4x = vel + h * k3v;
    vec3 k4v = geodesicAccel(p4, accelConst);

    vec3 nextPos = pos + (h / 6.0) * (k1x + 2.0 * k2x + 2.0 * k3x + k4x);
    vec3 nextVel = vel + (h / 6.0) * (k1v + 2.0 * k2v + 2.0 * k3v + k4v);

    float rNext = length(nextPos);
    bool crossedHorizon = rNext <= rs * 1.004;

    vec3 segEndPos = nextPos;
    if (crossedHorizon && r > rs * 1.004) {
      float tHoriz = clamp((r - rs * 1.004) / max(r - rNext, 1e-5), 0.0, 1.0);
      segEndPos = mix(pos, nextPos, tHoriz);
    }

    if (transmittance > 0.015) {
      vec3 dp1 = uInvDiskRot * segEndPos;
      bool yOutside = (dp0.y > localMaxH && dp1.y > localMaxH) || (dp0.y < -localMaxH && dp1.y < -localMaxH);
      bool rTooSmall = max(r, rNext) < rInner * 0.92;
      bool rTooLarge = min(length(dp0.xz), length(dp1.xz)) > rOuter * 1.04;

      if (!yOutside && !rTooSmall && !rTooLarge) {
        float dy = dp1.y - dp0.y;
        float tMin = 0.0;
        float tMax = 1.0;
        if (abs(dy) > 1e-5) {
          float ta = (-localMaxH - dp0.y) / dy;
          float tb = ( localMaxH - dp0.y) / dy;
          tMin = clamp(min(ta, tb), 0.0, 1.0);
          tMax = clamp(max(ta, tb), 0.0, 1.0);
        }

        float span = tMax - tMin;
        if (span > 1e-4) {
          float ds = length(segEndPos - pos) * span;
          // Use full dithering on primary n=0 disk to eliminate step bands;
          // use deterministic midpoint on strongly lensed photon-ring passes (minR < 2 rs)
          float jitterFrac = (minR < 2.0 * rs) ? 0.5 : (0.1 + 0.8 * dither);
          float t = tMin + span * jitterFrac;
          vec3 sampleWorld = mix(pos, segEndPos, t);
          vec3 sampleDisk = mix(dp0, dp1, t);
          vec3 midVel = normalize(vel + nextVel) * length(vel);

          evaluateDiskSample(
            sampleWorld,
            sampleDisk,
            midVel,
            rs,
            f0,
            rInner,
            rISCO,
            rOuter,
            ds,
            accumRadiance,
            transmittance
          );
        }
      }
    }

    pos = nextPos;
    vel = nextVel;

    if (crossedHorizon) {
      hitHorizon = true;
      break;
    }

    if (i == MAX_STEPS - 1 && rNext < 2.05 * rs) {
      hitHorizon = true;
    }
  }

  outExitVel = vel;
  outTransmittance = transmittance;
  outEscaped = !hitHorizon;
  return accumRadiance;
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 rayDir = rayDirFromNdc(ndc);

  float rs = 2.0 * max(uMass, 0.1);
  float rISCO = 3.0 * rs;
  float rInner = 2.32 * rs;
  float rOuter = max(rISCO + 6.5, 16.0);

  float r0 = length(uCameraPos);
  float safeR0 = max(r0, rs * 1.02);
  float f0 = sqrt(max(1e-5, 1.0 - rs / safeR0));
  float escapeRadius = max(r0 + 8.0 * rs, max(rOuter * 2.2, 36.0 * rs));
  float dither = ign(gl_FragCoord.xy);

  vec3 exitVel;
  float transmittance;
  bool escaped;
  float impactB;

  vec3 accumRadiance = traceGeodesic(
    rayDir,
    dither,
    rs,
    rISCO,
    rInner,
    rOuter,
    f0,
    escapeRadius,
    exitVel,
    transmittance,
    escaped,
    impactB
  );

  // Estimate sky-direction screen footprint safely outside branch divergence
  vec3 skyGradApprox = fwidth(exitVel);
  vec2 gradHint = vec2(length(skyGradApprox.xy), length(skyGradApprox.yz)) * 0.45;

  vec3 skyCol = escaped ? sampleSky(exitVel, uShowGrid, gradHint) : vec3(0.0);
  vec3 color = accumRadiance + skyCol * transmittance;

  // Sub-pixel 2-tap anti-aliasing strictly on the <1% critical photon sphere curve (b ~ 2.598 r_s)
  float bc = 2.5980762 * rs;
  if (abs(impactB - bc) < 0.065 * rs) {
    vec2 pxStep = 1.0 / max(uResolution, vec2(1.0));
    vec3 raySub = rayDirFromNdc(ndc + vec2(0.45, -0.45) * pxStep);
    vec3 exitVelSub;
    float transSub;
    bool escapedSub;
    float impactBSub;
    vec3 radSub = traceGeodesic(
      raySub,
      dither,
      rs,
      rISCO,
      rInner,
      rOuter,
      f0,
      escapeRadius,
      exitVelSub,
      transSub,
      escapedSub,
      impactBSub
    );
    vec3 skySub = escapedSub ? sampleSky(exitVelSub, uShowGrid, gradHint) : vec3(0.0);
    vec3 colorSub = radSub + skySub * transSub;
    color = 0.5 * (color + colorSub);
  }

  gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
}
