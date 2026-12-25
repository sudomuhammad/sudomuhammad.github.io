// The GLSL behind the land. Order of drawing: the visitor stirs the water (a small fluid
// simulation), the water bends a height field baked from the CV's passages, that field is
// drawn as a mesh into a buffer of ink amounts, and the last pass paints the buffer on paper.

/** Half-size of the land in world units; the mesh and the height field both cover it. */
export const EXTENT = { x: 2.3, y: 1.6 };
/** Passages plus the visitor's drops. */
export const MAX_SEEDS = 44;

const NOISE = `
float h12(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h12(i),h12(i+vec2(1,0)),f.x),mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return s;}
`;

export const QUAD = `void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}`;

const FLUID = NOISE + `uniform sampler2D uA,uD;uniform vec2 uPx;uniform float uAsp,uDt,uT;out vec4 o;
#define ST (gl_FragCoord.xy*uPx)
`;

/** Carry a field along the flow. */
export const ADVECT = FLUID + `uniform float uFade;void main(){vec2 v=texture(uD,ST).xy;o=texture(uA,ST-v*uDt*vec2(1./uAsp,1.))*uFade;}`;

/** Remember how far the water has moved each point. */
export const WARP = FLUID + `void main(){vec2 v=texture(uD,ST).xy;vec2 s=ST-v*uDt*vec2(1./uAsp,1.);vec2 c=texture(uA,s).xy,m=(texture(uA,s+vec2(uPx.x,0)).xy+texture(uA,s-vec2(uPx.x,0)).xy+texture(uA,s+vec2(0,uPx.y)).xy+texture(uA,s-vec2(0,uPx.y)).xy)*.25;o=vec4((mix(c,m,min(uDt*3.,.2))-2.*v*uDt)*exp(-uDt*.012),0,1);}`;

/** A push, or a drop spreading outwards. */
export const SPLAT = FLUID + `uniform vec2 uPt;uniform vec4 uC;uniform float uR,uRad;void main(){vec2 d=(ST-uPt)*vec2(uAsp,1.);float g=exp(-dot(d,d)/(uR*uR));o=texture(uA,ST)+uC*g+vec4(d/uR*uRad*g,0,0);}`;

/** Swirl, drift and drag. */
export const FORCES = FLUID + `uniform float uCalm;
float cu(vec2 s){return (texture(uA,s+vec2(uPx.x,0)).y-texture(uA,s-vec2(uPx.x,0)).y-texture(uA,s+vec2(0,uPx.y)).x+texture(uA,s-vec2(0,uPx.y)).x)*.5/uPx.y;}
float ps(vec2 q){return vn(q*2.3+vec2(0,uT*.10))+.4*vn(q*5.3-vec2(uT*.13,0));}
void main(){vec2 s=ST,v=texture(uA,s).xy;float a=texture(uD,s).a,c=cu(s);
 vec2 g=vec2(abs(cu(s+vec2(uPx.x,0)))-abs(cu(s-vec2(uPx.x,0))),abs(cu(s+vec2(0,uPx.y)))-abs(cu(s-vec2(0,uPx.y))));
 g/=length(g)+.02;v+=vec2(g.y,-g.x)*c*uPx.y*uDt*mix(13.,0.,uCalm);
 vec2 q=s*vec2(uAsp,1.);float e=.02;vec2 n=vec2(ps(q+vec2(0,e))-ps(q-vec2(0,e)),ps(q-vec2(e,0))-ps(q+vec2(e,0)))/(2.*e);
 v+=n*uDt*(.0055+.085*min(a,1.));v.y-=min(a,1.6)*uDt*.17;v*=exp(-uDt*mix(.32,1.1,uCalm));
 vec2 b=smoothstep(vec2(0),vec2(.04),s)*smoothstep(vec2(1),vec2(.96),s);o=vec4(v*b.x*b.y,0,1);}`;

export const DIVERGENCE = FLUID + `void main(){vec2 s=ST;o=vec4(.5*(texture(uA,s+vec2(uPx.x,0)).x-texture(uA,s-vec2(uPx.x,0)).x+texture(uA,s+vec2(0,uPx.y)).y-texture(uA,s-vec2(0,uPx.y)).y),0,0,1);}`;

export const PRESSURE = FLUID + `void main(){vec2 s=ST;o=vec4((texture(uA,s+vec2(uPx.x,0)).x+texture(uA,s-vec2(uPx.x,0)).x+texture(uA,s+vec2(0,uPx.y)).x+texture(uA,s-vec2(0,uPx.y)).x-texture(uD,s).x)*.25,0,0,1);}`;

/** Subtract the pressure gradient so the water stays incompressible. */
export const PROJECT = FLUID + `void main(){vec2 s=ST;o=vec4(texture(uA,s).xy-.5*vec2(texture(uD,s+vec2(uPx.x,0)).x-texture(uD,s-vec2(uPx.x,0)).x,texture(uD,s+vec2(0,uPx.y)).x-texture(uD,s-vec2(0,uPx.y)).x),0,1);}`;

/** Waves on the surface: x is its height now, y its height a moment ago. */
export const WAVE = FLUID + `void main(){vec2 s=ST,h=texture(uA,s).xy;float n=texture(uA,s+vec2(uPx.x,0)).x+texture(uA,s-vec2(uPx.x,0)).x+texture(uA,s+vec2(0,uPx.y)).x+texture(uA,s-vec2(0,uPx.y)).x;
 vec2 b=smoothstep(vec2(0),vec2(.03),s)*smoothstep(vec2(1),vec2(.97),s);o=vec4((2.*h.x-h.y+.42*(n-4.*h.x))*mix(.94,.9935,b.x*b.y),h.x,0,1);}`;

/** Where the cursor has brushed the mist aside. */
export const TRAIL = FLUID + `uniform vec2 uPt;uniform float uAmt,uFade;void main(){vec2 d=(ST-uPt)*vec2(uAsp,1.);o=vec4(min(texture(uA,ST).x*uFade+uAmt*exp(-dot(d,d)/.030),1.3),0,0,1);}`;

const LAND = `
uniform sampler2D uH;const vec2 EXT=vec2(${EXTENT.x.toFixed(2)},${EXTENT.y.toFixed(2)});
vec2 huv(vec2 p){return p/EXT*.5+.5;}
`;

/** The height field: x height, y the smooth field the rings are contours of, z the visitor's share, w how lit. */
export const BAKE = NOISE + `uniform sampler2D uW;uniform vec4 uS[${MAX_SEEDS}];uniform float uL[${MAX_SEEDS}];uniform int uN,uV;uniform float uAsp,uU;uniform vec2 uRes;out vec4 o;
float ridged(vec2 p){float a=.55,s=0.,w=1.;for(int i=0;i<6;i++){float n=1.-abs(2.*vn(p)-1.);n*=n;s+=a*n*w;w=clamp(n*1.7,0.,1.);p=mat2(1.62,1.18,-1.18,1.62)*p+vec2(3.7,1.9);a*=.52;}return s;}
void main(){vec2 p=(gl_FragCoord.xy/uRes*2.-1.)*vec2(${EXTENT.x.toFixed(2)},${EXTENT.y.toFixed(2)});
  vec2 ws=vec2(p.x/uAsp,p.y)*.5+.5;vec2 e=smoothstep(vec2(1.25),vec2(.9),abs(ws*2.-1.));
  vec2 q=p+texture(uW,ws).xy*e.x*e.y+(vec2(vn(p*5./uU),vn(p*5./uU+9.))-.5)*.055*uU;
  float E=0.,V=0.,K=0.;for(int i=0;i<uN;i++){vec4 s=uS[i];if(s.z<=0.)continue;float d=length(q-s.xy)/s.w;float b=s.z*exp(-pow(d+.0001,1.15)*1.9);b=b*b*b;E+=b;if(i>=uV)V+=b;K+=b*uL[i];}
  float v=V/max(E,1e-7),lit=K/max(E,1e-7);E=pow(E,.33333);
  float r=ridged(p*4.6/uU+vec2(2.3,7.1));
  float H=max(E-.10,0.)*(.40+1.05*r);
  o=vec4(H*.47*uU,E,smoothstep(.45,.75,v)*step(.06,E),smoothstep(.25,.75,lit));}`;

const CAMERA = `uniform vec3 uPos,uR,uUp,uF;uniform float uAsp;uniform vec2 uOff;
vec4 proj(vec3 w){vec3 d=w-uPos,c=vec3(dot(d,uR),dot(d,uUp),dot(d,uF));return vec4(c.x/(uAsp*.364)+uOff.x*c.z,c.y/.364+uOff.y*c.z,c.z*1.0051-.0601,c.z);}
`;

/** The mesh, `gx` by `gy` points, raised by uRise. */
export const landVertex = (gx: number, gy: number) =>
  CAMERA + LAND + `uniform float uRise;out vec2 vP;out float vD;
void main(){vec2 g=vec2(gl_VertexID%${gx},gl_VertexID/${gx})/vec2(${gx - 1},${gy - 1});vP=(g*2.-1.)*EXT;float h=textureLod(uH,g,0.).x*uRise;gl_Position=proj(vec3(vP,h));vD=gl_Position.w;}`;

/** Ink amounts for both states: contour rings, and the same land as brushwork. uDim fades what isn't lit. */
export const LAND_INK = NOISE + LAND + `uniform sampler2D uTr;uniform float uRise,uT,uU,uMist,uNear,uDim;uniform vec2 uRes;in vec2 vP;in float vD;layout(location=0) out vec4 o;layout(location=1) out vec4 o2;
vec4 cub(vec2 s){vec2 z=vec2(textureSize(uH,0)),x=s*z-.5,f=fract(x);x-=f;vec2 f2=f*f,f3=f2*f,w0=(1.-f)*(1.-f)*(1.-f)/6.,w1=(4.-6.*f2+3.*f3)/6.,w3=f3/6.,w2=1.-w0-w1-w3,g0=w0+w1,g1=w2+w3,a=(x-.5+w1/g0)/z,b=(x+1.5+w3/g1)/z;
  return g0.y*(g0.x*texture(uH,a)+g1.x*texture(uH,vec2(b.x,a.y)))+g1.y*(g0.x*texture(uH,vec2(a.x,b.y))+g1.x*texture(uH,b));}
void main(){vec2 s=huv(vP);vec4 t=cub(s);float E=t.y;
  // ink rings: the contour lines of the land seen from above
  float L=E*17.,w=max(fwidth(L),1e-4),i=floor(L),f=L-i,h1=h12(vec2(i,3.)),h2=h12(vec2(i,8.)),duty=.22+.58*h2;
  float c=smoothstep(0.,w,f)*(1.-smoothstep(duty,duty+w,f));c=mix(c,duty,smoothstep(.45,1.2,w));
  float ring=c*step(2.,i)*mix(.38,1.15,h1)*(.80+.40*vn(vP*4.+i));
  // the same land, painted
  vec2 e=vec2(1.6)/vec2(textureSize(uH,0));float h=t.x,hx=(texture(uH,s+vec2(e.x,0)).x-texture(uH,s-vec2(e.x,0)).x)/(4.*e.x*EXT.x),hy=(texture(uH,s+vec2(0,e.y)).x-texture(uH,s-vec2(0,e.y)).x)/(4.*e.y*EXT.y);
  vec2 e3=e*5.;float lap=(texture(uH,s+vec2(e3.x,0)).x+texture(uH,s-vec2(e3.x,0)).x+texture(uH,s+vec2(0,e3.y)).x+texture(uH,s-vec2(0,e3.y)).x-4.*h)/uU;
  vec3 n=normalize(vec3(-hx,-hy,.75));float a=2.5+.5*sin(uT*.06);vec3 l=normalize(vec3(cos(a),sin(a)*.2-.25,.62));
  float dark=smoothstep(.80,.05,dot(n,l));
  vec2 q=vP/uU;float hh=h/uU;
  float st=smoothstep(.34,.78,vn(vec2(q.x*46.+q.y*12.,hh*9.))*.6+vn(vec2(q.x*130.-q.y*30.,hh*20.))*.45);
  float ink=dark*(.22+1.25*st)+smoothstep(.0,.05,lap)*.40*st+.10;
  float tr=texture(uTr,gl_FragCoord.xy/uRes).x;ink*=smoothstep(.0,.17-.13*min(tr,1.),hh)*.75+.25*smoothstep(0.,.05,hh);
  // texture dots: small wet touches along the crests, as in old ink landscapes
  vec2 gc=q*92.+vec2(vn(q*30.),vn(q*30.+5.))*.8,ci=floor(gc),cf=fract(gc)-.5;vec3 cr=vec3(h12(ci),h12(ci+17.3),h12(ci+41.7));float dt_=smoothstep(.30,.16,length((cf-(cr.xy-.5)*.5)*vec2(1.7,1.1)))*step(.74,cr.z)*smoothstep(.55*uU,1.*uU,vD)*smoothstep(.004,-.02,lap)*smoothstep(.10,.22,hh)*smoothstep(2.9*uU,1.2*uU,vD);
  float cre=smoothstep(-.012,-.075,lap);ink=ink*(1.+.35*dark)+dt_*.42+cre*.10;
  float m=smoothstep(.33,.03,hh+.30*(fbm(q*3.1+vec2(uT*.070,uT*.022))-.5));
  float bank=smoothstep(.50,.70,fbm(q*vec2(1.6,2.6)+vec2(uT*.052,-uT*.016)+3.))*.86;
  m=clamp(max(m*.96,bank)*(1.-clamp(tr,0.,1.))*uMist,0.,1.);
  float nf=smoothstep(.45*uU*uNear,1.05*uU*uNear,vD);
  nf=mix(nf,1.,t.w*uDim*(1.-step(uNear,.99)));  // the range being read stays strong however near it is
  float lit=mix(1.,mix(.30,1.6,t.w),uDim);o=vec4(ring,vD,ink*(1.-m)*nf*lit,hh*(1.-m)*nf*mix(1.,mix(.40,1.,t.w),uDim));o2=vec4(t.z,m,0,1);}`;

/** Paper, washes, the opened mountain's clearing and the finished print. */
export const PAINT = NOISE + `uniform sampler2D uG,uG2,uSf;uniform float uWet;uniform vec2 uRes;uniform float uT,uInk,uPr,uFar,uU,uBoxOn,uFloor;uniform vec4 uSh,uBox;uniform vec3 uOpen;out vec4 o;
float fibre(vec2 p){float f=0.;for(int i=0;i<3;i++){float a=float(i)*1.1+.4;vec2 q=mat2(cos(a),sin(a),-sin(a),cos(a))*p;q.y+=.05*vn(q*vec2(3.,9.));f+=smoothstep(.80,.98,vn(q*vec2(4.,150.)+float(i)*17.))*smoothstep(.45,.9,vn(q*3.+9.));}return f;}
// The water's slope: a slow swell nobody caused, plus whatever the visitor stirred up.
vec2 slope(vec2 p,vec2 st){vec2 g=vec2(0);for(int i=0;i<6;i++){float f=float(i),a=f*2.4+.6,k=2.6+f*2.1;vec2 d=vec2(cos(a),sin(a));g+=d*cos(dot(p,d)*k+uT*sqrt(k)*.42+2.6*vn(p*1.1+f*7.+uT*.05))*(.030-.0025*f);}
  vec2 e=1./vec2(textureSize(uSf,0));g+=vec2(texture(uSf,st+vec2(e.x,0)).x-texture(uSf,st-vec2(e.x,0)).x,texture(uSf,st+vec2(0,e.y)).x-texture(uSf,st-vec2(0,e.y)).x)*5.;return clamp(g,-.45,.45);}
// Light gathered into a moving net on the bottom of the tray, as under any shallow water.
float net(vec2 p){float c=0.;vec2 q=p*2.3;for(int i=0;i<3;i++){float t=uT*(.34+.07*float(i));q+=vec2(sin(q.y*1.35+t+float(i)*1.9),cos(q.x*1.25-t*.9+float(i)*2.7))*.62;c+=pow(1.-abs(sin(q.x+q.y*.6+float(i))*cos(q.y-q.x*.3)),7.);}return c/3.;}
vec3 washi(vec2 p){vec3 c=vec3(.953,.936,.892)*(1.-.035*fbm(p*2.2+4.));return c*(1.-.040*fibre(p)-.018*(vn(p*260.)-.5));}
void main(){vec2 st=gl_FragCoord.xy/uRes,p=(gl_FragCoord.xy*2.-uRes)/uRes.y;float asp=uRes.x/uRes.y;
  vec2 bl=(vec2(vn(p*38.),vn(p*38.+7.))-.5)*.0030*uInk;           // edges bleed a little into the fibres
  float inside=0.,rim=0.;vec2 sp=p;
  if(uOpen.z>.001){vec2 d=p-uOpen.xy;float l=max(length(d),1e-4);vec2 n=d/l;float r=uOpen.z*(1.+.045*(vn(n*1.7+uT*.07)-.5)+.03*(vn(n*5.+3.)-.5));  // a clear drop pushes the ink outward
    inside=smoothstep(.004,-.004,l-r);sp=uOpen.xy+d*sqrt(max(1.-r*r/(l*l),0.));float b=.35+.9*vn(n*4.+9.);
    rim=(exp(-pow(abs(l-r-.004)/(.0045*b+.0012),2.))*1.25+exp(-pow(abs(l-r-.030)/(.0022*b+.0008),2.))*.6+exp(-pow(abs(l-r-.058)/.0014,2.))*.35)*smoothstep(0.,.3,uOpen.z);}
  vec2 s=(sp*vec2(1./asp,1.)*.5+.5)+bl;vec2 sl=vec2(0);if(uWet>.002){sl=slope(p,st)*uWet;s-=sl*vec2(1./asp,1.)*.085;}
  vec4 g=texture(uG,s),g2=texture(uG2,s);float d=g.y;
  float wash=0.,line=0.;
  if(uInk>0.){float j=.65+.7*vn(p*vec2(60.,14.));for(int k=1;k<=11;k++){float y=float(k)*.0145*j;vec4 b=texture(uG,s+vec2(0,y));if(b.y>d+(.055+.05*d)*uU||b.y<=0.){float z=float(k)/11.;wash=pow(max(1.-z,0.),1.7);line=k==1?1.:0.;break;}}}
  float air=exp(-max(d-.75*uU,0.)*uFar/uU),lift=smoothstep(.02,.12,g.w);
  float str=vn(p*vec2(46.,7.))*.6+vn(p*vec2(120.,16.))*.4;float dry=smoothstep(.18,.62,vn(p*vec2(210.,120.))*.6+vn(p*vec2(70.,26.))*.4);
  float A=mix(g.x*2.6,0.,uInk);
  A+=uInk*air*(g.z*1.62*mix(.62+.5*dry,1.,max(smoothstep(.35,1.1,g.z),smoothstep(1.1*uU,.6*uU,d)))+lift*(wash*(.55+1.25*str)+line*.75))+uInk*g.x*.13*air*(1.-g2.y)*lift;
  A=A*(1.-inside)+rim*(.55+.6*vn(p*vec2(90.,60.)));
  vec2 bx=max(abs(p-uBox.xy)-uBox.zw,0.);A*=mix(1.,.05+.95*smoothstep(0.,uOpen.z>0.?.42:.26,length(bx)),uBoxOn);
  vec3 absb=mix(vec3(1.05,1.,.92),vec3(.10,1.15,1.35),clamp(g2.x,0.,1.)*mix(1.,.80,uInk));
  vec2 pp=mix(p,p-uSh.xy,uPr);vec3 paper=washi(pp);float gran=1.+.24*(vn(pp*170.)-.5)+.18*(vn(pp*60.)-.5);
  paper=mix(paper,paper*vec3(.975,.982,.99),uInk*smoothstep(-.2,1.,p.y));
  if(uWet>.002){  // the ink floats, so its shadow falls on the tray a little way below it
    vec2 so=s+vec2(.010/asp,-.017)-sl*vec2(1./asp,1.)*.16;float sh=0.;for(int i=0;i<8;i++){float a=float(i)*.785+.3;sh+=texture(uG,so+vec2(cos(a)/asp,sin(a))*.0055).x;}
    vec3 bed=vec3(.892,.876,.832)*(1.-.045*fbm(p*1.3+2.))*(1.+.20*net(p-sl*1.9)-.03);bed*=1.-.20*min(sh/8.*2.2,1.)*(1.-inside);paper=mix(paper,bed,uWet);gran=mix(gran,1.,uWet);}
  vec3 c=paper*exp(-A*absb*gran);
  if(uWet>.002){float up=dot(sl,normalize(vec2(-.55,.83)));c+=uWet*(.95*max(up,0.)-.55*max(-up,0.))*vec3(1.,.985,.945);c+=uWet*smoothstep(.085,.20,up)*.30;}
  c*=1.-.15*smoothstep(.9,2.1,length(p*vec2(.75,1.)))*(1.-uPr);
  if(uPr>0.){vec2 b=abs(p-uSh.xy)-uSh.zw;b+=.004*(vec2(vn(p.yx*26.),vn(p*26.+4.))-.5)*2.;float sd=length(max(b,0.))+min(max(b.x,b.y),0.);
    float shd=length(max(abs(p-uSh.xy-vec2(.02,-.05)*uPr)-uSh.zw,0.));vec3 tray=vec3(.040,.047,.058)+vec3(.030,.036,.045)*fbm(p*1.4+vec2(uT*.03,uT*.02));
    tray+=.035*smoothstep(.68,.95,vn(p*vec2(2.,6.)+vec2(uT*.08,-uT*.05)));tray*=1.-.65*exp(-shd*9.);
    vec3 mat=washi(p*.8+5.)*vec3(.955,.945,.925);mat*=1.-.26*exp(-shd*15.)-.05*smoothstep(.6,1.9,length(p*vec2(.7,1.)));tray=mix(tray,mat,uFloor);
    c*=1.-.07*smoothstep(-.10,0.,sd)*uPr;c=mix(tray,c,smoothstep(.0025,-.0025,sd));}
  o=vec4(c+(h12(gl_FragCoord.xy+fract(uT*7.)*53.)-.5)*.010,1);}`;

export const BIRD_VERTEX = CAMERA + `in vec4 aB;uniform float uT,uU,uAl;uniform vec3 uFl;out float vA;
vec3 fly(float t){vec3 b=vec3(aB.x*2.-1.,fract(aB.y*7.13)*2.-1.,fract(aB.x*31.7)*2.-1.);b*=.45+.4*aB.y;
 b.x+=.55*sin(b.y*2.1+t*.61+1.)+.2*sin(b.z*3.7-t*.9);b.y+=.45*sin(b.x*1.7-t*.53);b.z+=.5*sin(b.x*2.3+t*.7);return uFl+b*vec3(.20,.12,.055)*uU+vec3(sin(t*.23)*.10,0,sin(t*.31)*.02)*uU;}
void main(){vec3 f=fly(uT),g=fly(uT-.05);vec4 c=proj(f),e=proj(g);vec2 v=(c.xy/c.w-e.xy/e.w)*vec2(uAsp,1.)+vec2(.0006,.0001);v/=length(v)+1e-6;
 float flap=sin(uT*(11.+aB.w*6.)+aB.x*60.);int id=gl_VertexID%6;float side=id<3?1.:-1.;int k=id%3;
 vec2 q=k==0?vec2(.42,0.):k==1?vec2(-.16,0.):vec2(-.30-.30*flap,side*(1.30-.45*abs(flap)));float z=mix(.0045,.0080,aB.w)*uU/c.w/.364*1.05;
 vec2 o=(v*q.x+vec2(-v.y,v.x)*q.y)*z;gl_Position=vec4(c.xy/c.w+o/vec2(uAsp,1.),0,c.w<.05?0.:1.);vA=uAl*mix(.6,.95,aB.w);}`;

export const BIRD_INK = `in float vA;out vec4 o;void main(){o=vec4(vec3(.075,.075,.085)*vA,vA);}`;
