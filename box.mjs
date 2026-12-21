import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto'
import {gzipSync,gunzipSync} from 'node:zlib'
export function seal(value,key){
 const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',Buffer.from(key,'base64'),iv)
 const encrypted=Buffer.concat([c.update(gzipSync(JSON.stringify(value))),c.final()])
 return Buffer.concat([iv,c.getAuthTag(),encrypted]).toString('base64')
}
export function unseal(text,key){
 const raw=Buffer.from(text,'base64'),c=createDecipheriv('aes-256-gcm',Buffer.from(key,'base64'),raw.subarray(0,12))
 c.setAuthTag(raw.subarray(12,28))
 return JSON.parse(gunzipSync(Buffer.concat([c.update(raw.subarray(28)),c.final()])))
}
