/** Nazwy wspólnych wartości pory dnia w shaderach. Wysyła je `bindSky`. */
export const SKY_UNIFORMS = [
  'vSun',
  'vSunshine',
  'vLevel',
  'vSkyTop',
  'vHorizon',
  'vSide',
  'vMist',
  'vSunAt',
  'vBelow',
] as const;

/** Pora dnia w shaderach. Te same wzory liczy `skyAt` w skyColour.ts. */
export const SKY = `
uniform vec4 vSun;        // kierunek promieni słońca albo księżyca, udział nocy
uniform vec4 vSunshine;   // światło bezpośrednie względem południa, jasność lamp
uniform vec4 vLevel;      // jasność otoczenia względem południa, godzina wieczoru
uniform vec4 vSkyTop;     // barwa nieba w zenicie, rosa
uniform vec4 vHorizon;    // barwa horyzontu, gęstość mgły przy ziemi
uniform vec4 vSide;       // łuna po stronie słońca, mgiełka w dali
uniform vec4 vMist;       // barwa mgły, świetliki
uniform vec4 vSunAt;      // prawdziwy kierunek do słońca, siła jego tarczy
uniform vec4 vBelow;      // barwa ziemi widzianej w odbiciach, siła odbić

/** Światło nieba z danego kierunku. \`soft\` od 0 do 1 rozmywa je jak chropowata powierzchnia. */
vec3 vSkyAt(vec3 d, float soft){
  float up = max(d.y, 0.0) + soft * 0.22;
  float high = sqrt(min(up, 1.0));
  float azimuth = dot(normalize(d.xz + 0.0001), normalize(vSunAt.xz)) * 0.5 + 0.5;
  float low = exp(-up * 3.2);
  vec3 sky = mix(vHorizon.rgb, vSkyTop.rgb, high) + vSide.rgb * azimuth * azimuth * azimuth * low * (0.45 - 0.2 * soft);
  float cloud = max(0.0, sin(d.x * 5.1 + d.z * 2.3) * sin(d.z * 4.3 - d.x * 1.7 + d.y * 6.0) - 0.25) * 0.55 * (1.0 - soft);
  sky += (vHorizon.rgb * 0.6 + vSide.rgb * 0.25) * cloud;
  float narrow = 26.0 / (1.0 + soft * soft * 30.0);
  sky += vSunshine.rgb * exp((dot(d, -vSun.xyz) - 1.0) * narrow) * 0.1 * narrow;
  vec3 ground = mix(vHorizon.rgb * 0.52 + vBelow.rgb * 0.3, vBelow.rgb, min(1.0, max(-d.y, 0.0) * 3.0 + soft * 0.3));
  return mix(ground, sky, smoothstep(-0.02 - soft * 0.5, 0.02 + soft * 0.5, d.y));
}
`;
