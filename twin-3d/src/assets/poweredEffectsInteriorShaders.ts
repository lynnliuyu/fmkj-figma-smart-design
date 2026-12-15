export const vertex = `varying vec2 vUv;varying vec3 vEye,vNormal;void main(){vUv=uv;vec4 mv=modelViewMatrix*vec4(position,1.);vEye=-mv.xyz;vNormal=normalMatrix*normal;gl_Position=projectionMatrix*mv;}`;

export const optics = `varying vec2 vUv;varying vec3 vEye,vNormal;uniform float uTime,uOpacity;
float bell(float d){return exp(-d*d);}
float line(float d,float w){float s=max(w,.6*fwidth(d));return bell(d/s)*sqrt(w/s);}
float incidence(){return min(1.,abs(dot(normalize(vNormal),normalize(vEye))));}
float ribbon(float phase){return mix(.18,pow(.5+.5*cos(phase),8.),1.-smoothstep(1.1,3.1,fwidth(phase)));}`;

export const extraction = `void main(){
float a=vUv.x*6.2831853,h=vUv.y,tide=h*(6.8-1.6*h)-uTime*2.6,fold=a+.21*sin(tide+3.*a)+.11*cos(2.*tide-a);
float eddy=.5+.5*cos(tide*1.8+fold*3.),fil=ribbon(fold*7.+tide*.65)+.38*ribbon(17.*fold+tide);
float plume=(.022+.076*fil+.024*eddy)*(.35+.65*eddy),lamp=.085*pow(h,1.45)+.018*bell((h-.45)*2.);
float feather=smoothstep(.08,.79,incidence())*smoothstep(.0,.33,h)*(1.-smoothstep(.89,1.,h));
gl_FragColor=vec4(vec3(1.,.78,.49)*lamp+vec3(.95,.94,.91)*plume,feather*uOpacity);}`;

export const cooktop = `void main(){vec2 p=abs(vUv*2.-1.);float r=length(vec2(max(p.x-.23,0.)*1.3,p.y));gl_FragColor=vec4(1.,.78,.53,(.22*bell(1.7*r)+.08*bell(2.8*r))*(1.-smoothstep(.6,1.,r))*uOpacity);}`;

export const washer = `void main(){
vec2 p=vUv*2.-1.;float r=length(p),t=uTime;vec2 q=p*(.82+.18*r*r);
float y=q.y+.16+.125*sin(3.9*q.x+t*2.)+.046*sin(7.6*q.x-t*3.1)+.108*q.x*cos(t*1.65);
float surface=line(y,.012)+.21*line(y-.035-.019*sin(q.x*8.+t),.006),filled=1.-smoothstep(-.025,.02,y);
float ripple=q.y*27.+3.*sin(q.x*5.+t*1.6)+2.1*sin(q.y*9.-t*1.4),ret=5.*sin(q.x*4.-t*1.8)+q.x*14.+1.3*cos(q.y*11.+t*2.);
float caustic=ribbon(ripple+1.35*ret)+.4*ribbon(ret-.8*ripple);
float glint=bell((p.x+.36*p.y+.52-.48*normalize(vEye).x)*7.)*smoothstep(-.4,.74,p.y);
vec3 glass=vec3(.63,.76,.82)*(.2*glint+.15*pow(r,5.)),water=mix(vec3(.067,.135,.189),vec3(.28,.43,.51),bell(y*2.8))+vec3(.24,.29,.32)*caustic*(.4+.6*bell(y*2.));
gl_FragColor=vec4(glass+water*filled+vec3(.51,.55,.55)*surface,uOpacity*(1.-smoothstep(.96,1.,r)));}`;

export const progress = `void main(){vec2 p=vUv*2.-1.;float d=length(p)-.91,tail=smoothstep(.45,.995,fract(atan(p.x,p.y)/6.2831853-uTime*.068+1.));gl_FragColor=vec4(.91,.94,.94,uOpacity*(line(d,.006)*(.09+.82*tail)+.18*bell(d/.033)*tail));}`;

export const screen = `uniform sampler2D uFilm;void main(){
vec2 p=vUv*2.-1.;float rim=pow(1.-incidence(),3.8);vec3 ref=reflect(-normalize(vEye),normalize(vNormal));
float strip=bell(4.2*(ref.x+.34*ref.y+.22)),light=1.03+.014*sin(1.6*uTime)+.008*sin(3.2*uTime);
vec3 emission=texture2D(uFilm,vUv).rgb*light*(1.-.045*dot(p,p))+vec3(.58,.72,.86)*(.0008*strip+.009*rim);
gl_FragColor=vec4(emission,uOpacity);
#include <colorspace_fragment>
}`;

export const ambilight = `uniform sampler2D uFilm;void main(){
vec2 p=(vUv*2.-1.)*vec2(1.52,1.88),q=abs(p)-vec2(.94,.89);
float d=max(0.,length(max(q*vec2(1.74,1.),0.))-.095);
vec3 rad=textureLod(uFilm,clamp(.5+.42*p,vec2(.12,.24),vec2(.88,.76)),6.25).rgb;
vec3 wash=mix(vec3(.73,.42,.23),vec3(.19,.36,.425),smoothstep(-.75,.55,p.y))+.48*sqrt(rad);
gl_FragColor=vec4(wash,uOpacity*(.34*bell(2.8*d)+.095*bell(1.85*d))*(1.-smoothstep(.59,.81,d)));}`;

export const nightlight = `void main(){float r=length(vUv*2.-1.),spill=.38*bell((r-.24)*3.4)+.13*bell((r-.2)*2.4);gl_FragColor=vec4(mix(vec3(1.,.78,.54),vec3(1.,.57,.24),smoothstep(.24,.72,r)),uOpacity*(.33+.67*smoothstep(.02,.35,r))*spill*(1.-smoothstep(.78,1.,r)));}`;

export const underglow = `void main(){float r=length(vUv*2.-1.);gl_FragColor=vec4(1.,.78,.48,.115*uOpacity*bell((r-.47)*9.)*(1.-smoothstep(.44,.92,r)));}`;

export const jetVertex = `attribute vec3 aTravel;attribute float aSeed;varying float vSeed;varying vec2 vUv;varying vec3 vEye,vNormal;void main(){
vUv=uv;vSeed=aSeed;vec4 mv=modelViewMatrix*vec4(position,1.);vec3 tan=mat3(modelViewMatrix)*aTravel,ce=cross(tan,-mv.xyz);
vec3 across=ce*inversesqrt(max(dot(ce,ce),.0000001));vEye=-mv.xyz;vNormal=cross(across,tan);
mv.xyz+=(2.*uv.x-1.)*across*(.00145+.0012*uv.y)*length(modelViewMatrix[0].xyz);gl_Position=projectionMatrix*mv;}`;

export const jets = `varying float vSeed;void main(){
float fall=vUv.y,x=2.*vUv.x-1.,phase=32.*(sqrt(.18+fall)-.424)-uTime*(8.8+vSeed*2.4)+37.*vSeed;
float glint=ribbon(phase)+.54*ribbon(phase*2.6+vSeed),body=(.55*bell(x*2.)+.45*bell(x*5.))*smoothstep(.04,.46,incidence());
gl_FragColor=vec4(.97,.947,.895,body*(.17+.26*glint)*(.55+.45*vSeed)*(1.-.32*fall)*(1.-smoothstep(.81+.12*vSeed,1.,fall))*uOpacity);}`;

export const vapour = `void main(){vec2 p=vUv*2.-1.;float r=length(p),swell=sin(p.x*6.+uTime*1.2)*sin(p.y*6.-uTime*.7);gl_FragColor=vec4(1.,.91,.81,uOpacity*(bell(r*2.)*(.16+.034*swell)+ribbon(r*36.-uTime*4.+.6*swell)*bell((r-.35)*5.)*.066)*(1.-smoothstep(.65,1.,r)));}`;
