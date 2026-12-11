import type { ShowcaseSheet } from './landing-showcase'

const parsePoints = (raw: string) =>
  raw
    .trim()
    .split(/\s+/)
    .map((row) => {
      const [id, type, code, rx, ry, room] = row.split('|')
      return { id, type, code, rx: Number(rx), ry: Number(ry), room }
    })

const parseAreas = (raw: string) =>
  raw
    .trim()
    .split(/\s+/)
    .map((row) => {
      const [id, name, x0, y0, x1, y1] = row.split('|')
      return { id, name, x0: Number(x0), y0: Number(y0), x1: Number(x1), y1: Number(y1) }
    })

export const BUILTIN_DEMO_SHEETS: ShowcaseSheet[] = [
  {
    id: 'sh-e66v7eqfbmuo',
    name: '一层开关布置图',
    floor: '一层',
    url: '/demo-plans/gy-1f-light.png',
    points: parsePoints(`
      uituovvpl009|switch-2|K1|0.168|0.164|厨房 yderfxdtpuba|downlight|L1|0.082|0.19|厨房 0r2ktzjg8p3a|downlight|L2|0.178|0.19|厨房
      ocuuoagpfx53|light-strip|L3|0.447|0.211|客厅 yd3lq3eais5f|panel-light|L4|0.769|0.259|玄关 16g7be0bkbdy|downlight|L5|0.082|0.296|厨房
      vo4vei48umsc|downlight|L6|0.178|0.296|厨房 bv0hgttjta39|ap-node|N1|0.178|0.338|厨房 z362x9s54bk8|spotlight|L7|0.305|0.325|餐厅
      495bnl0m9dkk|spotlight|L8|0.305|0.36|餐厅 33by9qa50qwo|spotlight|L9|0.329|0.325|餐厅 tdzema1w3g49|spotlight|L10|0.329|0.36|餐厅
      3oyr27x5o8dp|spotlight|L11|0.54|0.325|客厅 qza5vuq7bw9t|spotlight|L12|0.54|0.36|客厅 5fw0a65neu4z|spotlight|L13|0.564|0.325|客厅
      q7fpbvtfwua8|spotlight|L14|0.564|0.36|客厅 4h7zex5mppjo|touch-panel|G1|0.707|0.363|玄关 p7z8wf5kryxo|downlight|L15|0.082|0.407|厨房
      lhtwdz2pkvzu|downlight|L16|0.178|0.407|厨房 e6z0piyxd7bk|switch-3|K2|0.715|0.405|玄关 jpdg4dp91p4l|downlight|L17|0.753|0.413|玄关
      iwkatvlxqr41|light-strip|L18|0.447|0.474|客厅 hhftty3olark|downlight|L19|0.082|0.507|厨房 igfjjgpyb2hx|downlight|L20|0.178|0.507|厨房
      s0ywpoehxnt1|downlight|L21|0.753|0.496|玄关 6x6z1upj9cmk|speaker|G2|0.297|0.546|餐厅 0nuzj2plpdlx|switch-3|K3|0.394|0.566|过道
      7z2po8e15c4k|switch-3|K4|0.412|0.566|过道 oq8p8ngtr7ca|gateway|G3|0.504|0.574|过道 w8pmk0dkau5k|light-strip|L22|0.596|0.543|客厅
      koz32hrkgj7q|light-strip|L23|0.729|0.563|玄关 39he6t27tgr2|downlight|L24|0.165|0.608|楼梯 q8iyjb4cbs50|other-light|L25|0.216|0.608|楼梯
      ijz874v50vak|other-light|L26|0.26|0.608|楼梯 ngvr1bexxem3|other-light|L27|0.305|0.608|楼梯 yxdr3b2qpkhr|ap-node|N2|0.693|0.619|老人房
      okhk7xflj2wq|downlight|L28|0.425|0.66|过道 j1i4fw7uwcno|downlight|L29|0.49|0.66|过道 snbfof8xpec6|ceiling-light|L30|0.076|0.695|洗衣间
      n66kcgz3uzec|downlight|L31|0.154|0.695|楼梯 argu1sxxshy1|motion-sensor|S1|0.26|0.695|楼梯 shb0uonseirr|downlight|L32|0.366|0.686|楼梯
      9vyjsoc80g1v|switch-2|K5|0.41|0.699|过道 lin0jo3knp8x|switch-2|K6|0.544|0.71|老人房 msuzhddm2z8p|downlight|L33|0.609|0.703|老人房
      t1voo0gjpp36|downlight|L34|0.644|0.703|老人房 c3zn8c0rewmp|downlight|L35|0.456|0.726|公卫 7mldkjm4xtza|downlight|L36|0.55|0.761|老人房
      1ruuyvhjiiz6|other-light|L37|0.217|0.781|楼梯 cp7tdw1leght|other-light|L38|0.26|0.781|楼梯 jjt2bjal5k1l|other-light|L39|0.305|0.781|楼梯
      43re4atp9ekw|switch-2|K7|0.553|0.877|老人房 0gzbzyvc69bq|ac-router|N7|0.5244|0.5741|过道
    `),
    areas: parseAreas(`
      adp7pbnoa2wv|厨房|0.05|0.145|0.2|0.53 8twmj8g57uab|餐厅|0.205|0.15|0.43|0.555 nqsue84bu1js|客厅|0.43|0.15|0.69|0.555
      3g6how5khnp8|玄关|0.69|0.15|0.835|0.58 wk9nwlpto6t0|洗衣间|0.05|0.555|0.105|0.8 txwshmnze9xi|楼梯|0.107|0.57|0.39|0.79
      ybi7d970gzbn|过道|0.39|0.555|0.52|0.7 nyfb0chzwx2x|公卫|0.405|0.7|0.5|0.89 hyl8j1qwnvrv|老人房|0.52|0.615|0.735|0.885
    `),
  },
  {
    id: 'sh-dnm94rdx2k1c',
    name: '二层开关布置图',
    floor: '二层',
    url: '/demo-plans/gy-2f-light.png',
    points: parsePoints(`
      hwhrmg5mn7ug|switch-4|K8|0.499|0.163|主卧 xrwsilktq7i6|light-strip|L40|0.221|0.251|衣帽间 m7zmobftdqoj|downlight|L41|0.267|0.267|衣帽间
      69bpoa7v8vxg|downlight|L42|0.32|0.267|衣帽间 7pteb91kitf4|motion-sensor|S2|0.347|0.267|衣帽间 icfmzkg9brgr|downlight|L43|0.374|0.267|衣帽间
      bk5fkfgwbndv|downlight|L44|0.427|0.267|衣帽间 r3bwc8z1ydyq|downlight|L45|0.717|0.229|主卧 jax9ivqrwpjy|curtain-track|C1|0.76|0.233|主卧
      m2r9pqpks1n6|ap-node|N3|0.509|0.324|主卧 neilvwu43ewh|switch-2|K9|0.493|0.35|主卧 emwcg6n2zs17|downlight|L46|0.587|0.334|主卧
      3p7i6cqh06d2|downlight|L47|0.621|0.334|主卧 w7qs4p4kvfk0|downlight|L48|0.717|0.336|主卧 uyteciadthw1|light-strip|L49|0.227|0.443|主卫
      u3mfl9kpkiwn|downlight|L50|0.448|0.428|二层过道 oey1r682uq3y|light-strip|L51|0.686|0.464|主卧 hq9ytfiems9d|downlight|L52|0.717|0.448|主卧
      hnn7tj6g7162|downlight|L53|0.821|0.429|主卧阳台 nslya55k0kq3|curtain-track|C2|0.877|0.453|主卧阳台 cue92zdi2xmc|downlight|L54|0.199|0.481|主卫
      759ire378ijh|motion-sensor|S3|0.243|0.481|主卫 qsl3tf27288y|downlight|L55|0.288|0.481|主卫 ozj9iuw7n9gz|switch-2|K10|0.34|0.488|主卫
      egzc1d7fhogo|downlight|L56|0.447|0.519|二层过道 ssi23uojs9mq|downlight|L57|0.821|0.517|主卧阳台 cl86j6jl2moy|switch-4|K11|0.476|0.558|二层过道
      17qli0e4sask|gateway|G4|0.616|0.552|主卧 kr91vqij3yln|speaker|G5|0.639|0.552|主卧 wdtceq2l8sii|downlight|L58|0.182|0.581|主卫
      p0tjj7466y2o|other-light|L59|0.293|0.605|楼梯 ihigxhf4ncwb|other-light|L60|0.334|0.605|楼梯 qbgdg370258h|other-light|L61|0.377|0.605|楼梯
      ha9tfzyx7a3v|ap-node|N4|0.763|0.591|次卧 9vt9an13p3ck|switch-3|K12|0.492|0.669|次卧门厅 yz3l9m0lv0a9|downlight|L62|0.505|0.637|次卧门厅
      z5oyhpyox930|downlight|L63|0.573|0.637|次卧门厅 oqjssc4r52u4|light-strip|L64|0.619|0.672|次卧 kgn31tt1qesf|downlight|L65|0.233|0.679|楼梯
      cdt55rrc7jky|downlight|L66|0.441|0.679|楼梯 tztlq2b57ics|downlight|L67|0.527|0.712|次卫 guvf34262nnv|downlight|L68|0.678|0.679|次卧
      9q382smyvr9o|downlight|L69|0.713|0.681|次卧 6l4n1r7nwfux|other-light|L70|0.293|0.769|楼梯 e8mxpab83q0o|other-light|L71|0.334|0.769|楼梯
      fl9sqcpsl2kw|other-light|L72|0.377|0.769|楼梯 ag2i2yxr6tsp|switch-3|K13|0.632|0.859|次卧
    `),
    areas: parseAreas(`
      wb94742wdjop|生活阳台|0.12|0.18|0.22|0.39 o0zw09yhe0j9|衣帽间|0.22|0.15|0.485|0.395 yxwvy1q4nyts|主卫|0.13|0.4|0.355|0.565
      vya74glttwih|主卫|0.13|0.575|0.187|0.775 fqovoam0d4t1|二层过道|0.36|0.4|0.487|0.578 s7nehknqh6j3|主卧|0.49|0.15|0.765|0.578
      nu6yiiycy8w5|主卧阳台|0.777|0.37|0.935|0.58 2af52d338n63|楼梯|0.19|0.59|0.467|0.79 wcbg9k6awfcs|次卧门厅|0.47|0.585|0.603|0.69
      m9kaxojbzt33|次卫|0.48|0.69|0.595|0.865 78rrktmnvyms|次卧|0.603|0.59|0.81|0.88
    `),
  },
  {
    id: 'sh-csc4k45g3kuj',
    name: '三层开关布置图',
    floor: '三层',
    url: '/demo-plans/gy-3f-light.png',
    points: parsePoints(`
      vus4gzr8jgph|switch-3|K14|0.538|0.088|三层主卧 koymlw8mi5y9|downlight|L73|0.246|0.214|三层衣帽间 qi4wu8jbrqbx|downlight|L74|0.318|0.214|三层衣帽间
      2uc854u07uwv|downlight|L75|0.391|0.214|三层衣帽间 kevy9te8ug0a|downlight|L76|0.464|0.214|三层衣帽间 d4lp2lbik5t3|curtain-track|C3|0.713|0.203|三层主卧
      zjq9fptozlb1|ap-node|N5|0.228|0.226|三层衣帽间 dpjtjo52aswz|downlight|L77|0.464|0.324|三层衣帽间 tszaeg9r930i|downlight|L78|0.586|0.292|三层主卧
      su687ot08too|downlight|L79|0.625|0.292|三层主卧 3vnvy7d901j5|downlight|L80|0.258|0.415|三层主卫 qm8y8wbxyy3q|downlight|L81|0.312|0.409|三层主卫
      uuju8xuls0ky|downlight|L82|0.37|0.409|三层主卫 29uiyqyn0w0r|downlight|L83|0.464|0.435|三层过道 lm8ezxyja0qi|light-strip|L84|0.56|0.478|三层主卧
      kobydkw91uf5|downlight|L85|0.37|0.528|三层主卫 6mylv3cv4o99|switch-3|K15|0.476|0.525|三层过道 ii1wvk3119it|gateway|G6|0.64|0.556|三层主卧
      t77yrlpzgnk1|speaker|G7|0.665|0.556|三层主卧 nn73n6zk790s|other-light|L86|0.292|0.578|楼梯 r79by5zo9fmt|other-light|L87|0.339|0.578|楼梯
      6p737oopk2x0|other-light|L88|0.386|0.578|楼梯 oxie9tfjgyif|ap-node|N6|0.76|0.578|三层次卧 emj8o1p9q3v6|downlight|L89|0.542|0.635|三层次卧
      n6wn8yvj2jwg|downlight|L90|0.603|0.635|三层次卧 wtbbff37uocd|downlight|L91|0.225|0.68|楼梯 1anpdka8tpx2|downlight|L92|0.453|0.68|楼梯
      55st80ol5qp1|switch-3|K16|0.506|0.695|三层次卧 av85eaponzt1|downlight|L93|0.545|0.72|三层次卫 kholx18t69nr|light-strip|L94|0.646|0.688|三层次卧
      st2ws9ykvhyq|downlight|L95|0.698|0.68|三层次卧 k2s9qx0264m9|downlight|L96|0.736|0.68|三层次卧 nppf0m8nhpdf|curtain-track|C4|0.782|0.71|三层次卧
      98dak6d39frf|other-light|L97|0.292|0.783|楼梯 kz7mh7vc15n3|other-light|L98|0.339|0.783|楼梯 4rpt70ste362|other-light|L99|0.386|0.783|楼梯
      e46ifq79jhsb|switch-3|K17|0.7|0.892|三层次卧
    `),
    areas: parseAreas(`
      ip8hjgq205ap|三层衣帽间|0.22|0.08|0.5|0.34 zwzxbuf63nxa|三层主卫|0.22|0.34|0.415|0.56 b45weqmp4f8o|三层过道|0.415|0.34|0.5|0.56
      n7h02i9ajz0v|三层主卧|0.5|0.08|0.73|0.56 zfuxr39hs5vp|楼梯|0.19|0.565|0.48|0.795 8fusge9ld8nb|三层次卫|0.5|0.698|0.628|0.89
      q3id8qe2jxmd|三层次卧|0.5|0.565|0.795|0.898
    `),
  },
]
