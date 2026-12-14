export type DeviceGrant={subject:string;name:string;issuer:string;api:string;verifiedAt:number};
type Scope={issuer:string;api:string};
const subjectId=/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export function parseDeviceGrant(value:string|null,scope:Scope):DeviceGrant|null{
  if(!value)return null;
  try{
    const g=JSON.parse(value) as Partial<DeviceGrant>|null;
    if(!g||g.issuer!==scope.issuer||g.api!==scope.api||
       typeof g.subject!=="string"||!subjectId.test(g.subject)||typeof g.name!=="string"||
       !Number.isSafeInteger(g.verifiedAt)||g.verifiedAt!<=0)return null;
    // Only these fields are accepted; no server credentials are reconstructed.
    return {subject:g.subject,name:g.name,issuer:scope.issuer,api:scope.api,verifiedAt:g.verifiedAt!};
  }catch{return null;}
}

export async function unlockDeviceGrant<T extends {verifiedAt:number}>(input:{
  authorize:()=>Promise<boolean>;
  readGrant:()=>Promise<string|null>;
  readCheckpoint:(subject:string)=>Promise<T|null>;
  current:(verifiedAt:number)=>boolean;
  scope:Scope;
}):Promise<{grant:DeviceGrant;checkpoint:T}|null>{
  if(!await input.authorize())return null;
  const grant=parseDeviceGrant(await input.readGrant(),input.scope);
  if(!grant||!input.current(grant.verifiedAt))return null;
  const checkpoint=await input.readCheckpoint(grant.subject);
  if(!checkpoint||checkpoint.verifiedAt!==grant.verifiedAt||!input.current(checkpoint.verifiedAt))return null;
  return {grant,checkpoint};
}
