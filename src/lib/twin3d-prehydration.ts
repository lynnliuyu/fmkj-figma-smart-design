import { EEVEE_TWIN3D_PROTOCOL_VERSION } from '@/lib/twin3d-types'

export const TWIN3D_PREHYDRATION_KEY = '__EEVEE_TWIN3D_PREHYDRATION__'

export type Twin3dPrehydrationEntry = {
  origin: string
  source: MessageEventSource | null
  data: unknown
}

export type Twin3dPrehydrationBuffer = {
  queue: Twin3dPrehydrationEntry[]
  stop: () => void
}

/**
 * 生成 SSR 首屏内联预水合消息缓冲脚本（ES5 兼容，受现有 CSP `script-src 'unsafe-inline'` 允许）。
 * 在 React 水合及 Twin3dIframeViewport 注册 message 监听前，提前缓存 iframe 发出的
 * `twin:ready` / `twin:loading_progress` 消息（消费时仍会做严格的 origin + event.source 校验）。
 */
export function buildTwin3dPrehydrationScript(expectedOrigin: string): string {
  const safeOrigin = expectedOrigin && expectedOrigin !== 'null' ? expectedOrigin : ''
  const originLiteral = JSON.stringify(safeOrigin).replace(/</g, '\\u003c')
  const keyLiteral = JSON.stringify(TWIN3D_PREHYDRATION_KEY)
  const protocolLiteral = JSON.stringify(EEVEE_TWIN3D_PROTOCOL_VERSION)
  return (
    `(function(){var k=${keyLiteral};if(window[k])return;` +
    `var o=${originLiteral},p=${protocolLiteral},b=[];` +
    `var fn=function(e){` +
    `var d=e&&e.data;` +
    `if(!d||typeof d!=='object'||d.protocol!==p)return;` +
    `if(d.kind!=='twin:ready'&&d.kind!=='twin:loading_progress')return;` +
    `var eo=e.origin;` +
    `if(!eo||eo==='null'||(eo!==window.location.origin&&eo!==o))return;` +
    `var entry={origin:eo,source:e.source,data:d};` +
    `if(b.length<32){b.push(entry);return;}` +
    `if(d.kind==='twin:ready'){var idx=-1;for(var i=0;i<b.length;i++){if(b[i].data&&b[i].data.kind!=='twin:ready'){idx=i;break;}}b[idx>=0?idx:0]=entry;return;}` +
    `for(var j=b.length-1;j>=0;j--){if(b[j].data&&b[j].data.kind!=='twin:ready'){b[j]=entry;return;}}` +
    `b[b.length-1]=entry;` +
    `};` +
    `window[k]={queue:b,stop:function(){window.removeEventListener('message',fn);delete window[k];}};` +
    `window.addEventListener('message',fn);` +
    `})();`
  )
}
