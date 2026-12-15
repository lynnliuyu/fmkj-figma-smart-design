/** All coordinates and angles are local to the appliance.  Use derivatives to
 * soften features narrower than a pixel when orbiting out to the whole house. */
export const vertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vEye, vNormal;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position,1.);
    vEye = -mv.xyz;
    vNormal = normalMatrix * normal;
    gl_Position = projectionMatrix * mv;
  }
`;

export const optics = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vEye, vNormal;
  uniform float uTime, uOpacity;
  float bell(float d) { return exp(-d*d); }
  float line(float d, float w) {
    float spread = max(w, .6*fwidth(d));
    return bell(d/spread) * sqrt(w/spread);
  }
  float incidence() {
    return min(1., abs(dot(normalize(vNormal), normalize(vEye))));
  }
  float ribbon(float phase) {
    float contrast = 1. - smoothstep(1.1,3.1,fwidth(phase));
    return mix(.18, pow(.5+.5*cos(phase),8.),contrast);
  }
`;

// The high-frequency term follows the SAME folds as the broad veil. The wide
// lamp wash underneath remains stationary while the folds travel up the intake.
export const extraction = /* glsl */ `
  void main() {
    float a = vUv.x*6.2831853;
    float h = vUv.y;
    float tide = h*(6.8-1.6*h) - uTime*2.6;
    float fold = a + .21*sin(tide+3.*a) + .11*cos(2.*tide-a);
    float eddy = .5 + .5*cos(tide*1.8+fold*3.);
    float filament = ribbon(fold*7. + tide*.65) + .38*ribbon(17.*fold+tide);
    float plume = (.022+.076*filament+.024*eddy)*(.35+.65*eddy);
    float lamp = .085*pow(h,1.45) + .018*bell((h-.45)*2.);
    float feather = smoothstep(.08,.79,incidence()) * smoothstep(.0,.33,h)
                  * (1.-smoothstep(.89,1.,h));
    vec3 light = vec3(1.,.78,.49)*lamp + vec3(.95,.94,.91)*plume;
    gl_FragColor = vec4(light, feather*uOpacity);
  }
`;

export const cooktop = /* glsl */ `
  void main() {
    vec2 p = abs(vUv*2.-1.);
    float r = length(vec2(max(p.x-.23,0.)*1.3,p.y));
    float wash = (.22*bell(1.7*r)+.08*bell(2.8*r)) * (1.-smoothstep(.6,1.,r));
    gl_FragColor = vec4(1.,.78,.53, wash*uOpacity);
  }
`;

export const washer = /* glsl */ `
  void main() {
    vec2 p = vUv*2.-1.;
    float r = length(p);
    float t = uTime;
    // Refract the meniscus through a convex porthole. Two travelling waves
    // with different periods expose moving reflections through the wash.
    vec2 q = p * (.82 + .18*r*r);
    float y = q.y+.16+.125*sin(3.9*q.x+t*2.)+.046*sin(7.6*q.x-t*3.1)
            + .108*q.x*cos(t*1.65);
    float surface = line(y,.012) + .21*line(y-.035-.019*sin(q.x*8.+t),.006);
    float filled = 1.-smoothstep(-.025,.02,y);
    float ripple = q.y*27. + 3.*sin(q.x*5.+t*1.6) + 2.1*sin(q.y*9.-t*1.4);
    float returnFlow = 5.*sin(q.x*4.-t*1.8)+q.x*14.+1.3*cos(q.y*11.+t*2.);
    float caustic = ribbon(ripple+1.35*returnFlow) + .4*ribbon(returnFlow-.8*ripple);
    float glint = bell((p.x+.36*p.y+.52-.48*normalize(vEye).x)*7.) * smoothstep(-.4,.74,p.y);
    vec3 glass = vec3(.63,.76,.82)*(.2*glint + .15*pow(r,5.));
    vec3 water = mix(vec3(.067,.135,.189),vec3(.28,.43,.51),bell(y*2.8));
    water += vec3(.24,.29,.32)*caustic*(.4+.6*bell(y*2.));
    vec3 tint = glass + water*filled + vec3(.51,.55,.55)*surface;
    gl_FragColor = vec4(tint, uOpacity*(1.-smoothstep(.96,1.,r)));
  }
`;

export const progress = /* glsl */ `
  void main() {
    vec2 p = vUv*2.-1.;
    float d = length(p)-.91;
    float angle = fract(atan(p.x,p.y)/6.2831853 - uTime*.068 + 1.);
    float tail = smoothstep(.45,.995,angle);
    float arc = line(d,.006)*(.09+.82*tail) + .18*bell(d/.033)*tail;
    gl_FragColor = vec4(.91,.94,.94,uOpacity*arc);
  }
`;

export const screen = /* glsl */ `
  uniform sampler2D uFilm;
  void main() {
    vec2 p = vUv*2.-1.;
    float rim = pow(1.-incidence(),3.8);
    vec3 reflected = reflect(-normalize(vEye),normalize(vNormal));
    float strip = bell(4.2*(reflected.x+.34*reflected.y+.22));
    vec3 film = texture2D(uFilm,vUv).rgb;
    float light = 1.03+.014*sin(1.6*uTime)+.008*sin(3.2*uTime);
    vec3 emission = film*light * (1.-.045*dot(p,p));
    // 低反射抗眩光 OLED 镀膜：大幅抑制杂乱高光亮斑，只留极克制边缘微光
    emission += vec3(.58,.72,.86) * (.0008*strip + .009*rim);
    gl_FragColor = vec4(emission,uOpacity);
    #include <colorspace_fragment>
  }
`;

// Diffusion follows a rounded rectangular screen, not the radius of a disc.
// Derive both colour and intensity from the artwork so the throw is spatially
// coherent even while the procedural fallback is replaced by the HD frame.
export const ambilight = /* glsl */ `
  uniform sampler2D uFilm;
  void main() {
    vec2 p = (vUv*2.-1.)*vec2(1.52,1.88);
    vec2 q = abs(p)-vec2(.94,.89);
    float d = max(0.,length(max(q*vec2(1.74,1.),0.))-.095);
    vec2 sampleUV = clamp(.5+.42*p, vec2(.12,.24), vec2(.88,.76));
    // A bias alone leaks sharp columns wherever clamping drives dFdy to zero.
    // Select the same low-frequency mip throughout the light footprint.
    vec3 radiance = textureLod(uFilm,sampleUV,6.25).rgb;
    vec3 sky = vec3(.19,.36,.425);
    vec3 dusk = vec3(.73,.42,.23);
    vec3 wash = mix(dusk,sky,smoothstep(-.75,.55,p.y)) + .48*sqrt(radiance);
    float falloff = .34*bell(2.8*d)+.095*bell(1.85*d);
    gl_FragColor = vec4(wash,uOpacity*falloff*(1.-smoothstep(.59,.81,d)));
  }
`;

export const nightlight = /* glsl */ `
  void main() {
    vec2 p = vUv*2.-1.;
    float r = length(p);
    float spill = .38*bell((r-.24)*3.4) + .13*bell((r-.2)*2.4);
    float occlusion = .33+.67*smoothstep(.02,.35,r);
    vec3 tint = mix(vec3(1.,.78,.54),vec3(1.,.57,.24),smoothstep(.24,.72,r));
    gl_FragColor = vec4(tint,uOpacity*occlusion*spill*(1.-smoothstep(.78,1.,r)));
  }
`;

export const underglow = /* glsl */ `
  void main() {
    float r = length(vUv*2.-1.);
    float core = bell((r-.47)*9.) * (1.-smoothstep(.44,.92,r));
    gl_FragColor = vec4(1.,.78,.48,.115*uOpacity*core);
  }
`;

// The jets have real, separate 3D trajectories; only their optical footprint
// is screen-facing. At a distance conserve average energy below one pixel.
export const jetVertex = /* glsl */ `
  attribute vec3 aTravel;
  attribute float aSeed;
  varying float vSeed;
  varying vec2 vUv;
  varying vec3 vEye, vNormal;
  void main() {
    vUv = uv;
    vSeed = aSeed;
    vec4 mv = modelViewMatrix*vec4(position,1.);
    vec3 tangent = mat3(modelViewMatrix)*aTravel;
    vec3 crossEye = cross(tangent,-mv.xyz);
    vec3 across = crossEye*inversesqrt(max(dot(crossEye,crossEye),.0000001));
    float width = (.00145+.0012*uv.y)*length(modelViewMatrix[0].xyz);
    vEye = -mv.xyz;
    vNormal = cross(across,tangent);
    mv.xyz += (2.*uv.x-1.)*across*width;
    gl_Position = projectionMatrix*mv;
  }
`;

export const jets = /* glsl */ `
  varying float vSeed;
  void main() {
    float fall = vUv.y;
    float x = 2.*vUv.x-1.;
    float phase = 32.*(sqrt(.18+fall)-.424) - uTime*(8.8+vSeed*2.4) + 37.*vSeed;
    float glint = ribbon(phase)+.54*ribbon(phase*2.6+vSeed);
    float body = (.55*bell(x*2.)+.45*bell(x*5.)) * smoothstep(.04,.46,incidence());
    float scatter = (.17+.26*glint)*(.55+.45*vSeed) * (1.-.32*fall);
    float fade = (1.-smoothstep(.81+.12*vSeed,1.,fall));
    gl_FragColor = vec4(.97,.947,.895,body*scatter*fade*uOpacity);
  }
`;

export const vapour = /* glsl */ `
  void main() {
    vec2 p = vUv*2.-1.;
    float r = length(p);
    float swell = sin(p.x*6.+uTime*1.2)*sin(p.y*6.-uTime*.7);
    float haze = bell(r*2.)*(.16+.034*swell);
    float ripple = ribbon(r*36.-uTime*4.+.6*swell)*bell((r-.35)*5.)*.066;
    gl_FragColor = vec4(1.,.91,.81,uOpacity*(haze+ripple)*(1.-smoothstep(.65,1.,r)));
  }
`;
