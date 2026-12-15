/**
 * 内置场景库：与后台「场景库」的初始内容一一对应（同样的文案、匹配规则与照片）。
 * - 后台场景库一条启用的都没有时（例如新部署的自建服务器），方案的「生活场景」章节和房间场景改用这里的场景，章节不会空白；
 * - 后台「场景库」列表页的「补齐内置场景」、scripts/seed-proposal-library.ts 也从这里导入（按标识跳过已有的场景）。
 *
 * 匹配规则（与后台一致，见 lib/scenes.ts）：
 * - roomTypes：适用的房间类型，留空 = 任何房间；
 * - requiredDevices：全部都有才出现；anyDevices：至少有一种才出现（留空不限）；
 * - scope：room = 在每个符合条件的房间里判断；house = 按整套房子判断，只出现一次。
 * 日间照片为 Unsplash 授权图片（credit 字段记录作者）；观影、睡眠与起夜使用 AI 夜景意向图。
 */
import type { ManagedScene } from './scenes'
import { nightScenePhotoForScene } from './scene-night-photos'

export type BuiltinScene = ManagedScene & {
  slug: string
  sortOrder: number
  /** 照片作者或生成来源 */
  credit: string
}

const PRESETS: Record<string, string[]> = {
  '@swl': ['smart-lock', 'touch-panel', 'switch-1', 'switch-2', 'switch-3', 'switch-4'],
  '@spl': ['touch-panel', 'switch-1', 'switch-2', 'switch-3', 'switch-4', 'smart-lock'],
  '@swc': ['switch-1', 'switch-2', 'switch-3', 'switch-4', 'touch-panel', 'curtain-track'],
  '@p': ['entrance', 'corridor', 'stairs', 'bathroom', 'closet', 'garage', 'utility'],
}
const splitList = (v: string) => (!v ? [] : (PRESETS[v] ?? v.split(',')))

const SCENE_TABLE = `
arrive-home|回家模式|开锁后玄关灯、客厅灯依次亮起，窗帘自动打开|进门的那一刻，生活开始切换。|开锁即回家，灯光与窗帘依次就位|ARRIVE|指纹 / 人脸开锁，或在玄关面板按「回家」;玄关灯先亮，客厅主灯随后亮起;窗帘打开，需要时空调开启|house|arrive|entrance,living||@swl|10|傍晚亮着灯的住宅入口|Brian Babb / Unsplash
leave-home|离家模式|一键关闭全屋灯光和窗帘，安防设备进入布防|出门一键，全屋安心。|关灯、关帘、布防一次完成|LEAVE|玄关面板或手机按「离家」;全屋灯光、窗帘关闭;摄像头、门磁进入布防状态|house|arrive|entrance,living||@spl|20|通向暗室的门|Felix Mulderrig / Unsplash
guest|会客模式|主灯与筒灯全亮，窗帘打开，营造明亮待客氛围|客人来了，灯光先招呼。||WELCOME|客厅面板按「会客」;主灯、筒灯全亮;窗帘打开|room|focus|living,dining||downlight,ceiling-light,pendant-light,spotlight,panel-light|30|明亮客厅里相对的沙发|Zac Gudakov / Unsplash
movie|观影模式|主灯关闭，灯带保留柔和暖光，窗帘闭合|灯光退场，电影开场。||MOVIE|按「观影」或语音开启;主灯关闭，灯带 30% 暖光;窗帘闭合|room|focus|living,theater,leisure||light-strip,curtain-track|40|客厅转角沙发与窗边|Christian Lambert / Unsplash
night-up|起夜模式|感应到有人起身，夜灯低亮度亮起，躺回后自动关闭|夜里起身，脚下有光。||NIGHT|夜间人体传感器感应到有人;夜灯 / 灯带 10% 亮起，不刺眼;无人后自动关闭|room|rest|bedroom,kids,corridor,bathroom|motion-sensor|light-strip,downlight,other-light,wall-light|50|夜间柔光走廊|Fabio Sasso / Unsplash
sleep|睡眠模式|关闭卧室灯光，窗帘闭合，进入安静睡眠状态|把一天的忙碌，留在灯光之外。||SLEEP|床头开关按「睡眠」;灯光渐暗后关闭;窗帘闭合|room|rest|bedroom,kids||@swc|60|床边亮着的台灯|Jp Valery / Unsplash
kitchen-safety|厨房安全|烟雾或燃气异常时立即推送手机，并发出声光提醒|烟火气里，也要安心。||SAFETY|烟感检测到异常;本地声光报警;手机收到推送|room|care|kitchen,dining||smoke-sensor|70|现代厨房|Lotus Design N Print / Unsplash
bathroom-leak|卫生间防水|检测到积水立即推送手机，避免漏水扩大|漏水，第一时间知道。||LEAK|水浸探头检测到积水;手机立即收到推送|room|care|bathroom,kitchen,balcony,utility|water-sensor||80|带浴缸和大窗的卫生间|Murad Kerimli / Unsplash
elder-care|老人看护|长时间无人活动或夜间异常时通知家人|看不见的角落，也值得被关心。||CARE|人体传感器持续记录活动;设定时间内无活动时提醒家人|house|care|bedroom,bathroom,corridor|motion-sensor||90|坐在椅子上休息的人|Keith Tanner / Unsplash
security-alarm|安防报警|布防期间门窗被打开或有人闯入，立即推送并录像|门口的动静，看得见。||SECURE|离家后自动布防;门磁 / 摄像头发现异常;推送提醒并保存录像|house|care|||camera,contact-sensor,doorbell,smart-lock|100|墙上的监控摄像头|Alan J. Hendry / Unsplash
whole-wifi|全屋 WiFi|AP 组网覆盖全屋，漫游无缝，智能设备稳定在线|每个房间，信号都满格。||NETWORK|AC 路由统一管理;各房间 AP 覆盖，自动漫游|house|network|||ap-node,ceiling-ap,ac-router|110|无线路由器与交换机|User_Pascal / Unsplash
motion-on|人来灯亮|感应到有人自动亮灯，不用摸黑找开关|人到，灯就亮。||AUTO ON|人体传感器感应到有人;灯光自动亮起，夜间自动降低亮度|room|arrive|@p|motion-sensor||120|嵌灯照亮的现代走廊|Franco Debartolo / Unsplash
motion-off|人走灯灭|无人一段时间后自动关灯，避免忘关灯|人走，灯不留。||AUTO OFF|持续无人 3 分钟;灯光自动关闭|room|arrive|@p|motion-sensor||130|阳光下空无一人的走廊|Spencer Plouzek / Unsplash
intercom|家庭传声|通过智能音箱全屋广播或房间对讲|一句话，传到每个房间。||VOICE|对音箱说「广播：开饭了」;其他房间音箱同步播放|house|focus||speaker||140|暖光下边柜上的音箱|Tim Schmidbauer / Unsplash
`.trim()

export const BUILTIN_SCENES: BuiltinScene[] = SCENE_TABLE.split('\n').map((line) => {
  const [
    slug,
    name,
    summary,
    headline,
    sub,
    tagline,
    steps,
    scope,
    chapter,
    rooms,
    req,
    any,
    sort,
    alt,
    credit,
  ] = line.split('|')
  const night = nightScenePhotoForScene(name)
  return {
    slug,
    name,
    summary,
    headline,
    subtitle: sub || null,
    tagline,
    steps: steps.split(';'),
    scope: scope as ManagedScene['scope'],
    chapter: chapter as ManagedScene['chapter'],
    roomTypes: splitList(rooms),
    requiredDevices: splitList(req),
    anyDevices: splitList(any),
    sortOrder: Number(sort),
    credit: night ? 'AI 夜间场景意向图 / image_gen' : credit,
    id: `builtin-${slug}`,
    image: night
      ? { url: night.url, alt: night.alt }
      : { url: `/proposal/photos/scenes/${slug}.webp`, alt },
  }
})

export const SCENE_CHAPTERS = [
  { value: 'arrive', label: '回家与离家' },
  { value: 'rest', label: '休息与睡眠' },
  { value: 'care', label: '安全与关怀' },
  { value: 'focus', label: '专注与休闲' },
  { value: 'network', label: '网络与基础' },
] as const
