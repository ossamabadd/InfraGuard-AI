import React, {useEffect,useRef,useState} from "react";
import {ActivityIndicator,AppState,BackHandler,KeyboardAvoidingView,Platform,Pressable,ScrollView,StyleSheet,Switch,Text,TextInput,View} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import * as DeviceAuth from "expo-local-authentication";
import Constants,{ExecutionEnvironment} from "expo-constants";
import {exchangeCodeAsync,useAuthRequest} from "expo-auth-session";
import {randomUUID} from "expo-crypto";

import {getCurrentPositionAsync,requestForegroundPermissionsAsync} from "expo-location";
import {discardPhoto} from "./media";
import {takeFieldPhoto} from "./fieldPhoto";
import {prepareJob,canCorrect,recover409,resolvedDraft,SyncHttpError,fromFieldSnapshot,changesForUpload,type DraftBaseline,type RecoverySnapshot,type RecoveryChoices,type FieldControl,type FieldAnswer,type Job} from "./remoteOutbox";
import {Bar,Button,EmptyState,Info,Micro,Title,p,s} from "./ui";
import {NetworkLabel,type FieldNotice} from "./SyncStatus";
import {Icon} from "./Art";
import {Bridge} from "./Bridge";
import {emptyIndex,groupFieldRounds,isActionable,type FieldIndex,type RemoteMission,type RemoteStatus} from "./fieldIndex";
import {FIELD_ACCESS_MS,hasUsableCopy,hasNewCorrection,isFieldAccessCurrent,needsDownload,priorSubmission,pruneFieldCache,type Submission} from "./fieldRetention";
import {parseDeviceGrant,unlockDeviceGrant,type DeviceGrant} from "./deviceGrant";
import {useAutoSync} from "./useAutoSync";
import {portalIssuer as issuer,portalApi as api,mobileClient as clientId,type DeviceChallenge,type PortalToken} from "./portalSync";
import {deviceLogin,redirectUri} from "./deviceLogin";
import {PhotoView} from "./Evidence";
import {FieldRounds} from "./FieldRounds";
import {FieldRepairs,useRepairBook} from "./FieldRepairs";
import {repairDone,repairPending} from "./repairQueue";
import {DeviceCode} from "./DeviceCode";
import {createFieldApi} from "./fieldApi";
import {fieldJobs,runFieldQueue} from "./fieldQueue";
import {grantKey,grantOptions,clearGrant,indexKey,readCheckpoint,refreshFieldIndex,readField,
  hasFieldLink,forgetFieldLink,startFieldSession,resumeFieldSession,endFieldSession,savedFieldState,syncSavedField,fieldSender} from "./fieldStore";
import {loadFieldBook,saveFieldBook} from "./storage";

// Keycloak endpoints can be prepared even when this screen opens offline.
const discovery={
  authorizationEndpoint:issuer+"/protocol/openid-connect/auth",
  tokenEndpoint:issuer+"/protocol/openid-connect/token",
};
const readGrant=()=>SecureStore.getItemAsync(grantKey,grantOptions);
const grantScope={issuer,api};
async function verifyDevice(){
  if(!await SecureStore.isAvailableAsync()||await DeviceAuth.getEnrolledLevelAsync()===DeviceAuth.SecurityLevel.NONE)
    throw new Error("Activez d’abord un verrouillage sécurisé sur cet appareil.");
  return (await DeviceAuth.authenticateAsync({promptMessage:"Vérifier l’accès hors connexion",
    cancelLabel:"Annuler",fallbackLabel:"Utiliser le code de l’appareil",
    biometricsSecurityLevel:"strong",disableDeviceFallback:false})).success;
}
async function persistGrant(grant:DeviceGrant){
  await SecureStore.setItemAsync(grantKey,JSON.stringify(grant),grantOptions);
}
export const canOpenConnectedField=Boolean(issuer&&api&&Platform.OS!=="web"&&Constants.executionEnvironment!==ExecutionEnvironment.StoreClient);

type Bundle={mission:RemoteMission;items:{code:string;label:string;required:boolean;photoRequired:boolean}[];
  history:{missionId:string;revision:number;approvedAt:string}[]};
type Draft={bundle:Bundle;controls:FieldControl[];job?:Job;previous?:Submission;baseline?:DraftBaseline;photoCounts?:Record<string,number>;correctionReason?:string;cachedAt?:number};
type Notebook=Record<string,Draft>;
const answers:Record<FieldAnswer,string>={PASS:"Conforme",FAIL:"Défaut",NOT_APPLICABLE:"Sans objet"};

/** Resume authorized uploads at startup, even when the user opens the local notebook first. */
export function LockedFieldSync({notify}:{notify:(value?:FieldNotice)=>void}){
  const [state,setState]=useState<FieldNotice>();
  useEffect(()=>{
    let mounted=true;
    void savedFieldState().then(value=>{
      if(mounted)setState(value==="queued"?"pending":value==="review"?"review":undefined);
    }).catch(()=>{if(mounted)setState("pending");});
    return ()=>{mounted=false;notify(undefined);};
  },[notify]);
  const {phase,connection}=useAutoSync("field",state==="pending"||state==="review"?"saved":"",async signal=>{
    await syncSavedField(signal);
    if(signal.aborted)return;
    const next=await savedFieldState();
    if(!signal.aborted)setState(next==="unlinked"?"expired":next==="clear"?"done":"review");
  });
  useEffect(()=>{
    notify(state!=="pending"||connection==="offline"?state:phase==="running"?"sending":phase==="retry"?"retry":"pending");
  },[state,phase,connection,notify]);
  return null;
}

export function ConnectedField({leave,hidden=false}:{leave:()=>void;hidden?:boolean}){
  const [remember,setRemember]=useState(false);
  const [linked,setLinked]=useState(false);
  const [request,response,prompt]=useAuthRequest({clientId,redirectUri,
    scopes:remember?["openid","profile","offline_access"]:["openid","profile"],usePKCE:true},discovery);
  const login=useRef<AbortController|null>(null);
  const [device,setDevice]=useState<DeviceChallenge>();
  const [preparing,setPreparing]=useState("");
  useEffect(()=>{
    let mounted=true;
    void hasFieldLink().then(value=>{if(mounted)setLinked(value);}).catch(()=>{});
    return ()=>{mounted=false;login.current?.abort();};
  },[]);
  const handled=useRef<string|null>(null);
  const tokens=useRef<ReturnType<typeof createFieldApi>|null>(null);
  const [expired,setExpired]=useState(false);
  const [owner,setOwner]=useState("");
  const restartGrant=useRef<DeviceGrant|null>(null);
  const [restartEnabled,setRestartEnabled]=useState(false);
  useEffect(()=>{
    if(owner)return;
    let mounted=true;
    void readGrant().then(raw=>{
      const grant=parseDeviceGrant(raw,grantScope);
      if(mounted)setRestartEnabled(!!grant&&isFieldAccessCurrent(grant.verifiedAt,Date.now()));
    }).catch(()=>{if(mounted)setRestartEnabled(false);});
    return ()=>{mounted=false;};
  },[owner]);
  const [localSession,setLocalSession]=useState(false);
  function useGrant(grant:DeviceGrant|null){restartGrant.current=grant;setRestartEnabled(Boolean(grant));}
  const [operator,setOperator]=useState("");
  const [fieldIndex,setFieldIndex]=useState<FieldIndex>(emptyIndex);
  const indexRef=useRef<FieldIndex>(emptyIndex);
  const lease=useRef(0);
  const [verifiedAt,setVerifiedAt]=useState(0);
  const [clock,setClock]=useState(()=>Date.now());
  function setLease(value:number){lease.current=value;setVerifiedAt(value);setClock(Date.now());}
  useEffect(()=>{
    const tick=()=>setClock(Date.now());
    const deadline=verifiedAt+FIELD_ACCESS_MS;
    const timer=deadline>Date.now()?setTimeout(tick,deadline-Date.now()+1):undefined;
    const subscription=AppState.addEventListener("change",state=>{if(state==="active")tick();});
    return ()=>{if(timer!==undefined)clearTimeout(timer);subscription.remove();};
  },[verifiedAt]);
  const [drafts,setDrafts]=useState<Notebook>({});
  const local=useRef<Notebook>({});
  const writes=useRef(Promise.resolve());
  const [selection,setSelection]=useState("");
  const page=useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [busy,setBusy]=useState(false);
  const [syncing,setSyncing]=useState(false);
  const locked=busy||syncing;
  const [options,setOptions]=useState(false);
  const taskLock=useRef(false);
  const [recovery,setRecovery]=useState<{snapshot:RecoverySnapshot;choices:RecoveryChoices}|null>(null);
  useEffect(()=>setRecovery(null),[selection]);
  const [issue,setIssue]=useState("");
  const [notice,setNotice]=useState("");
  const [work,setWork]=useState(false);
  const repairs=useRepairBook(owner,setIssue);
  useEffect(()=>{if(issue)page.current?.scrollTo({y:0,animated:true});},[issue]);
  const canAccess=isFieldAccessCurrent(verifiedAt,clock)&&isFieldAccessCurrent(verifiedAt,Date.now());
  const draft=canAccess&&selection&&!fieldIndex.unavailable.includes(selection)?drafts[selection]:undefined;
  function assertAccess(){
    if(!isFieldAccessCurrent(lease.current,Date.now())){
      setClock(Date.now());
      throw new Error("Accès hors ligne expiré. Actualisez les missions en ligne.");
    }
  }
  const canEdit=Boolean(draft&&!draft.job&&isActionable(draft.bundle.mission));

  async function read<T>(path:string,init:RequestInit={}):Promise<T>{
    if(!tokens.current)throw new SyncHttpError(401);
    return readField<T>(tokens.current,path,init);
  }
  async function prune(subject:string,unavailable:readonly string[],clear=false){
    await writes.current;
    if(subject!==owner)throw Error("La session a changé.");
    const next=pruneFieldCache(local.current,Date.now(),unavailable,clear);
    if(next===local.current)return false;
    // Use the same writer as edits so a slow database cannot overwrite a newer draft.
    await save(next);
    setSelection(id=>local.current[id]?id:"");
    return true;
  }
  async function reconcile(subject:string,signal?:AbortSignal) {
    const key=indexKey(subject);
    const startedAt=Date.now();
    let next:FieldIndex;
    try{
      if(!tokens.current)throw new SyncHttpError(401);
      next=await refreshFieldIndex(tokens.current,isFieldAccessCurrent(lease.current,startedAt)?indexRef.current:emptyIndex,
        Object.keys(local.current),signal);
    }catch(error){
      if(error instanceof SyncHttpError&&error.status===403){
        setLease(0);indexRef.current=emptyIndex;setFieldIndex(emptyIndex);setSelection("");
        useGrant(null);
        try{await clearGrant();}finally{await AsyncStorage.removeItem(key);}
        throw error;
      }
      throw error;
    }
    if(signal?.aborted)return;
    indexRef.current=next;setFieldIndex(next);setLease(startedAt);
    setSelection(id=>next.unavailable.includes(id)?"":id);
    await AsyncStorage.setItem(key,JSON.stringify({index:next,verifiedAt:startedAt}));
    if(restartGrant.current?.subject===subject){
      const updated={...restartGrant.current,verifiedAt:startedAt};
      try{await persistGrant(updated);useGrant(updated);}catch{useGrant(null);}
    }
    await prune(subject,next.unavailable);
  }
  async function save(next:Notebook){
    if(!owner)throw new Error("Aucun inspecteur actif.");
    local.current=next;
    const write=writes.current.catch(()=>{}).then(()=>saveFieldBook(owner,JSON.stringify(next)));
    writes.current=write;
    try{await write;setDrafts(local.current);}
    catch{setIssue("Impossible d’enregistrer le dossier hors ligne.");throw new Error("Stockage local indisponible.");}
  }
  function change(next:Draft){return save({...local.current,[next.bundle.mission.id]:next});}
  async function establishSession(token:PortalToken,signal:AbortSignal){
    if(signal.aborted)return;
    tokens.current=createFieldApi(token);
    try{
      const identity=await read<{subject:string;name:string;roles:string[]}>("/session",{signal});
      const savedGrant=await readGrant();
      const prior=parseDeviceGrant(savedGrant,grantScope);
      const allowed=identity.roles.some(role=>["inspector","technician","supervisor"].includes(role));
      if(!allowed||!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(identity.subject)){
        if(prior?.subject===identity.subject){
          setLease(0);setSelection("");useGrant(null);
          await clearGrant();await AsyncStorage.removeItem(indexKey(identity.subject));
        }
        throw new Error("Un compte de technicien ou de responsable technique est nécessaire.");
      }
      if(signal.aborted)return;
      if(savedGrant&&prior?.subject!==identity.subject)await clearGrant();
      useGrant(prior?.subject===identity.subject?prior:null);
      tokens.current=await startFieldSession(identity.subject,token,remember);
      setLinked(remember&&!!token.refresh);
      await repairs.open(identity.subject,identity.roles.includes("technician"));
      setWork(false);
      await loadNotebook(identity.subject,identity.name,await readCheckpoint(identity.subject));
      setExpired(false);setLocalSession(false);
      setNotice(remember&&!token.refresh?"Le compte ne permet pas les envois après fermeture.":"");
    }catch(error){
      tokens.current=null;
      throw error;
    }
  }
  function signIn(acquire:(signal:AbortSignal)=>Promise<PortalToken>){
    void task(async()=>{
      const controller=new AbortController();
      login.current=controller;
      try{
        const token=await acquire(controller.signal);
        setDevice(undefined);
        await establishSession(token,controller.signal);
      }catch(error){
        if(!controller.signal.aborted)throw error;
      }finally{login.current=null;setDevice(undefined);}
    });
  }
  useEffect(()=>{
    if(response?.type!=="success"||!response.params.code||!request?.codeVerifier)return;
    const code=response.params.code;
    if(handled.current===code)return;
    handled.current=code;
    const verifier=request.codeVerifier;
    signIn(async()=>{
      const token=await exchangeCodeAsync({clientId,code,redirectUri,extraParams:{code_verifier:verifier}},discovery);
      return {access:token.accessToken,refresh:token.refreshToken,
        expires:Date.now()+Math.max(0,(token.expiresIn??30)-10)*1000};
    });
  },[response,request]);
  async function loadNotebook(subject:string,name:string,checkpoint:Awaited<ReturnType<typeof readCheckpoint>>,offline=false){
    const raw=await loadFieldBook(subject);
    const next=raw?JSON.parse(raw) as Notebook:{};
    if(offline&&(!checkpoint||!isFieldAccessCurrent(checkpoint.verifiedAt,Date.now())))
      throw new Error("Accès hors ligne expiré. Connectez-vous en ligne.");
    local.current=next;setDrafts(next);setOperator(name);setOwner(subject);setSelection("");
    indexRef.current=checkpoint?.index??emptyIndex;
    setFieldIndex(indexRef.current);setLease(checkpoint?.verifiedAt??0);
  }
  async function restoreOffline(){
    await task(async()=>{
      const restored=await unlockDeviceGrant({authorize:verifyDevice,readGrant,readCheckpoint,
        current:time=>isFieldAccessCurrent(time,Date.now()),scope:grantScope});
      if(!restored)throw new Error("Reprise hors ligne indisponible. Vérifiez votre accès en ligne ou réessayez.");
      tokens.current=await resumeFieldSession(restored.grant.subject);
      await repairs.open(restored.grant.subject);
      await loadNotebook(restored.grant.subject,restored.grant.name,restored.checkpoint,true);
      useGrant(restored.grant);setLocalSession(!tokens.current);setLinked(!!tokens.current);
      setNotice(tokens.current?"Les envois reprendront au retour du réseau.":"Mode hors ligne. Les envois nécessitent une connexion à votre compte.");
    });
  }
  async function enableRestart(){
    await task(async()=>{
      if(!tokens.current)throw new Error("Connectez-vous en ligne pour activer la reprise.");
      if(!await verifyDevice())return;
      await reconcile(owner);
      assertAccess();
      const grant={...grantScope,subject:owner,name:operator.slice(0,120),verifiedAt:lease.current};
      await persistGrant(grant);useGrant(grant);
      setNotice("Reprise activée sur cet appareil uniquement.");
    });
  }
  async function disableRestart(){
    await task(async()=>{await clearGrant();useGrant(null);setNotice("Reprise hors ligne désactivée sur cet appareil.");});
  }
  async function signOut(){
    await task(async()=>{
      await writes.current;
      await endFieldSession();
      repairs.clear();setWork(false);
      setLinked(false);setRemember(false);
      useGrant(null);setLocalSession(false);setExpired(false);tokens.current=null;setLease(0);local.current={};setDrafts({});setOwner("");
      indexRef.current=emptyIndex;setFieldIndex(emptyIndex);setSelection("");setIssue("");setNotice("");
    });
  }
  function connect(){
    if(!request||busy)return;
    void prompt().catch(()=>setIssue("Impossible d’ouvrir le service d’identité."));
  }
  async function task(action:()=>Promise<void>){
    if(taskLock.current)return;
    taskLock.current=true;setBusy(true);setIssue("");setNotice("");
    try{await action();}
    catch(e){
      if(e instanceof SyncHttpError&&e.status===401)setExpired(true);
      setIssue(e instanceof Error?e.message:"Action impossible.");
    }
    finally{taskLock.current=false;setBusy(false);}
  }
  async function loadServerDraft(id:string,pending?:Job,signal?:AbortSignal):Promise<Draft>{
    for(let attempt=0;attempt<2;attempt++){
      const [bundle,snapshot]=await Promise.all([read<Bundle>("/missions/"+id,{signal}),read<RecoverySnapshot>("/missions/"+id+"/inspection",{signal})]);
      if(bundle.mission.id!==id||snapshot.missionId!==id)throw new Error("Réponse serveur incohérente.");
      if(bundle.mission.revision!==snapshot.revision||bundle.mission.status!==snapshot.status)continue;
      if(pending&&pending.revision!==snapshot.revision)throw new Error("La mission a changé sur le serveur. Comparez les versions avant de modifier les saisies.");
      return {bundle,...fromFieldSnapshot(bundle.items,snapshot,pending),correctionReason:snapshot.correctionReason??undefined};
    }
    throw new Error("Le dossier change sur le serveur. Réessayez dans un instant.");
  }
  async function reopenDraft(){
    await task(async()=>{
      assertAccess();
      const current=local.current[selection];
      if(!current?.job||indexRef.current.unavailable.includes(selection))return;
      const pending=current.job.state==="conflict"&&canCorrect(current.job.failedStatus)?current.job:undefined;
      if(!pending&&current.job.state!=="received")return;
      const next=await loadServerDraft(selection,pending);
      if(!pending&&next.bundle.mission.status!=="CORRECTION_REQUIRED")
        throw new Error("Le superviseur n’a pas demandé de corrections. La réception reste confirmée.");
      if(pending&&!["ASSIGNED","IN_PROGRESS","CORRECTION_REQUIRED"].includes(next.bundle.mission.status))
        throw new Error("Le dossier serveur n’est plus modifiable. Les saisies restent sur cet appareil.");
      await change({...next,previous:priorSubmission(current)});
      setNotice(pending?"Les éléments non envoyés peuvent être modifiés.":"Les réponses et preuves déjà reçues sont conservées.");
    });
  }

  async function open(id:string){
    if(indexRef.current.unavailable.includes(id))return;
    const before=local.current[id];
    const item=indexRef.current.missions.find(m=>m.id===id);
    const correction=item&&hasNewCorrection(before,item);
    if(!correction&&isFieldAccessCurrent(lease.current,Date.now())&&before&&hasUsableCopy(before,Date.now())){
      setSelection(id);setNotice("");return;
    }
    await task(async()=>{
      assertAccess();
      const hydrated=await loadServerDraft(id);
      if(correction&&!hasNewCorrection(before,hydrated.bundle.mission))
        throw Error("Cette correction a changé. Actualisez les tournées.");
      await change(correction?{...hydrated,previous:priorSubmission(before)}:{...hydrated,cachedAt:Date.now()});
      setSelection(id);
    });
  }
  function edit(index:number,patch:Partial<FieldControl>){
    const current=local.current[selection];
    if(!current||current.job||taskLock.current||!isFieldAccessCurrent(lease.current,Date.now()))return;
    // Render edits immediately, while durable writes remain serialized.
    const next={...current,cachedAt:undefined,controls:current.controls.map((c,i)=>i===index?{...c,...patch}:c)};
    setDrafts({...local.current,[selection]:next});
    void change(next).catch(()=>{});
  }
  async function addPhoto(index:number,camera:boolean){
    await task(async()=>{
      assertAccess();
      if(local.current[selection].controls[index].photos.length>=20)throw Error("Limite de 20 photos pour ce contrôle.");
      const image=await takeFieldPhoto(camera,assertAccess);
      if(!image)return;
      const current=local.current[selection];
      const photos=current.controls[index].photos;
      await change({...current,cachedAt:undefined,controls:current.controls.map((c,i)=>i===index?{...c,photos:[...photos,{fileKey:image.file,name:"preuve.jpg",marks:[],width:image.width,height:image.height}]}:c)});
    });
  }
  async function removePhoto(index:number,fileKey:string){
    await task(async()=>{
      assertAccess();
      const current=local.current[selection];
      if(!current||current.job)return;
      await change({...current,cachedAt:undefined,controls:current.controls.map((c,i)=>i!==index?c:
        {...c,photos:c.photos.filter(photo=>photo.fileKey!==fileKey)})});
      await discardPhoto(fileKey).catch(()=>setNotice("Photo retirée du dossier. Nettoyage du stockage incomplet."));
    });
  }
  async function gps(index:number){
    await task(async()=>{
      assertAccess();
      if(!(await requestForegroundPermissionsAsync()).granted)throw new Error("Autorisation de localisation refusée.");
      const fix=await getCurrentPositionAsync();
      assertAccess();
      const current=local.current[selection];
      if(!current||current.job||indexRef.current.unavailable.includes(selection))return;
      await change({...current,cachedAt:undefined,controls:current.controls.map((c,i)=>i===index?{...c,
        position:{latitude:fix.coords.latitude,longitude:fix.coords.longitude,accuracy:fix.coords.accuracy,
          measuredAt:new Date(fix.timestamp).toISOString()}}:c)});
    });
  }
  async function reviewConflict(){
    await task(async()=>{
      assertAccess();
      const current=local.current[selection];
      if(current?.job?.state!=="conflict"||
        indexRef.current.unavailable.includes(selection))return;
      const snapshot=await read<RecoverySnapshot>("/missions/"+selection+"/inspection");
      if(snapshot.missionId!==selection)throw new Error("Réponse serveur incohérente.");
      if(!["ASSIGNED","IN_PROGRESS","CORRECTION_REQUIRED"].includes(snapshot.status))
        throw new Error("Le dossier serveur n’est plus modifiable. Les saisies locales sont conservées.");
      if(snapshot.revision<=current.job.revision)
        throw new Error("Aucune version serveur plus récente. Les saisies locales sont conservées.");
      setRecovery({snapshot,choices:{}});
    });
  }
  async function queueRecovery(){
    await task(async()=>{
      assertAccess();
      const current=local.current[selection];
      if(!recovery||!current?.job||indexRef.current.unavailable.includes(selection))return;
      const job=recover409(current.job,owner,recovery.snapshot,recovery.choices,randomUUID);
      await change({...current,...resolvedDraft(current.controls,recovery.snapshot,job),
        correctionReason:recovery.snapshot.correctionReason??undefined,
        bundle:{...current.bundle,mission:{...current.bundle.mission,
        status:recovery.snapshot.status as RemoteStatus,revision:recovery.snapshot.revision}},job});
      setRecovery(null);
      setNotice("Reprise enregistrée. Les éléments restants seront envoyés automatiquement.");
    });
    wake();
  }


  async function submit(){
    await task(async()=>{
      assertAccess();
      await writes.current;
      const current=local.current[selection];
      const mission=current.bundle.mission;
      if(mission.status!=="ASSIGNED"&&mission.status!=="IN_PROGRESS"&&mission.status!=="CORRECTION_REQUIRED")return;
      if(indexRef.current.unavailable.includes(mission.id))throw new Error("Cette mission ne vous est plus accessible.");
      if(!current.job){
        const missing=current.bundle.items.find((item,index)=>{
          const control=current.controls[index];
          return (!control.answer&&(item.required||control.note.trim()||control.position||control.photos.length))
            ||(item.photoRequired&&!control.photos.length&&!current.photoCounts?.[item.code]);
        });
        if(missing)throw new Error("Contrôle ou preuve manquante : "+missing.label);
        await change({...current,cachedAt:undefined,job:prepareJob({missionId:mission.id,owner,baseRevision:mission.revision,
          remoteStatus:mission.status,controls:changesForUpload(current.controls,current.baseline)},randomUUID)});
      }
      setNotice(localSession||expired?"Envoi enregistré. Reconnectez votre compte pour le transmettre.":"Envoi enregistré. La synchronisation est automatique.");
      setSelection("");
    });
    wake();
  }
  const downloads=useRef(true);
  const [autoDownload,setAutoDownload]=useState(true);
  async function prepareOffline(signal:AbortSignal){
    const session=tokens.current;
    if(!session||!downloads.current)return;
    const valid=()=>!signal.aborted&&tokens.current===session&&downloads.current&&isFieldAccessCurrent(lease.current,Date.now());
    // User edits and the upload queue take precedence over downloads.
    const rounds=groupFieldRounds(indexRef.current.missions);
    try{
      for(const {stops} of rounds)for(const item of stops){
        if(!valid())return;
        const {id}=item;
        const before=local.current[id];
        if(!isActionable(item)||indexRef.current.unavailable.includes(id))continue;
        const correction=hasNewCorrection(before,item);
        if(!correction&&!needsDownload(before,item.revision,Date.now()))continue;
        setPreparing(id);
        const copy=await loadServerDraft(id,undefined,signal);
        if(!valid())return;
        if(taskLock.current||local.current[id]!==before||indexRef.current.unavailable.includes(id))continue;
        if(correction){
          if(hasNewCorrection(before,copy.bundle.mission))
            await change({...copy,previous:priorSubmission(before)});
        }else await change({...copy,cachedAt:Date.now()});
      }
    }finally{setPreparing("");}
  }
  const syncScope=owner?(!localSession&&!expired&&tokens.current?owner:""):linked&&!busy?"saved":"";
  const {wake,phase,connection}=useAutoSync("field",syncScope,async signal=>{
    if(!owner){
      await syncSavedField(signal);
      if(!signal.aborted&&!await hasFieldLink()){
        setLinked(false);
        setIssue("Reconnectez le compte professionnel pour reprendre les envois.");
      }
      return;
    }
    if(taskLock.current)throw Error("Action en cours");
    // Network work must not prevent offline capture on a slow or captive network.
    // Account changes and conflict resolution wait for the current pass.
    setSyncing(true);
    try{
      try{
        try{await writes.current;}catch{await save(local.current);}
        await reconcile(owner,signal);
        const session=tokens.current;
        if(signal.aborted||!session)return;
        assertAccess();
        const jobs=fieldJobs(local.current,owner);
        // A user can finish another inspection during the pull. Only send durable jobs.
        await writes.current;
        await runFieldQueue({
          jobs,owner,index:indexRef.current,signal,send:fieldSender(session,signal),
          save:job=>change({...local.current[job.missionId],job}),
          onResult:next=>setNotice(next.state==="received"?"Réception confirmée. Le dossier est en validation.":"Envoi à vérifier dans le dossier."),
        });
        if(jobs.length&&!signal.aborted)await reconcile(owner,signal);
        if(!signal.aborted){
          const completed=await repairs.sync(session,signal);
          if(completed&&!signal.aborted)setNotice("Travaux reçus par le portail. Le responsable peut les vérifier.");
        }
      }finally{setSyncing(false);}
      if(!signal.aborted)await prepareOffline(signal);
    }catch(error){
      if(signal.aborted)return;
      if(error instanceof SyncHttpError&&(error.status===401||error.status===403)){
        await forgetFieldLink();
        setLinked(false);
        setExpired(true);setIssue(error.status===401?"Session expirée. Vos saisies sont conservées.":"Accès refusé. Vérifiez votre compte et vos habilitations.");return;
      }
      throw error;
    }
  });

  // Returning from the local notebook should also bring in new assignments.
  const wasHidden=useRef(hidden);
  useEffect(()=>{
    if(wasHidden.current&&!hidden&&owner)wake();
    wasHidden.current=hidden;
  },[hidden,owner,wake]);
  const unavailable=new Set(fieldIndex.unavailable);
  const visible=new Map((canAccess?fieldIndex.missions:[]).filter(m=>!unavailable.has(m.id)).map(m=>[m.id,m]));
  for(const localDraft of canAccess?Object.values(drafts):[]){
    if(!hasUsableCopy(localDraft,Date.now()))continue;
    const m=localDraft.bundle.mission;
    if(unavailable.has(m.id))continue;
    if(!visible.has(m.id)||localDraft.job?.state==="received"&&visible.get(m.id)?.revision===m.revision){
      visible.set(m.id,{...m,status:localDraft.job?.state==="received"?"PENDING_REVIEW":m.status});
    }
  }
  const offline=connection==="offline";
  const disconnected=localSession||expired;
  const pending=Object.values(drafts).filter(d=>d.job?.state==="queued"&&!unavailable.has(d.bundle.mission.id)).length+
    repairs.rows.filter(repairPending).length;
  const activeRepairs=repairs.rows.filter(row=>!repairDone(row)||row.issue||repairPending(row)).length;
  const conflicts=Object.values(drafts).filter(d=>d.job?.state==="conflict"&&!unavailable.has(d.bundle.mission.id)).length+
    repairs.rows.filter(row=>row.issue).length;
  const date=(time:string|number)=>new Date(time).toLocaleString("fr-FR",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
  const syncText=disconnected?"Connexion au compte requise":offline?"Reprise dès le retour du réseau":
    phase==="running"?"Synchronisation en cours…":phase==="retry"?"Nouvel essai automatique prévu":
    verifiedAt?"Actualisé le "+date(verifiedAt):"En attente de synchronisation";
  const forget=linked&&<Button secondary icon="close" disabled={locked} label="Désactiver les envois après fermeture"
    action={()=>void task(async()=>{
      await forgetFieldLink();setLinked(false);setRemember(false);
      setNotice("Envois après fermeture désactivés sur cet appareil.");
    })}/>;
  const auth=device?<View style={style.card}>
    <DeviceCode device={device}/>
    <Button secondary label="Annuler" icon="close" action={()=>login.current?.abort()}/>
  </View>:<>
    <View style={[s.card,s.inner,s.row]}>
      <View style={[s.grow,{gap:5}]}>
        <Text style={s.bold}>Envois après fermeture</Text>
        <Text style={s.sub}>{linked
          ?"Choix pour la prochaine connexion. Elle remplacera l’autorisation actuelle."
          :"Sur votre téléphone personnel, autorisez les transferts en arrière-plan. Le système décide du moment de l’envoi."}</Text>
      </View>
      <Switch accessibilityLabel="Envois après fermeture" disabled={busy} value={remember} onValueChange={setRemember}
        trackColor={{true:p.blue}}/>
    </View>
    <Button label={owner?"Se reconnecter pour synchroniser":"Se connecter"} disabled={!request||busy||offline} action={connect}/>
    <Button secondary label="Utiliser un code de connexion" disabled={busy||offline}
      action={()=>signIn(signal=>deviceLogin(signal,setDevice,remember))}/>
    {linked&&<View style={[s.card,s.inner]}>
      <Text style={s.sub}>Les envois restent autorisés pour le compte précédent.</Text>
      {forget}
    </View>}
  </>;
  useEffect(()=>{
    if(hidden)return;
    const handler=BackHandler.addEventListener("hardwareBackPress",()=>{
      if(device)login.current?.abort();
      else if(draft)setSelection("");
      else if(!busy)leave();
      return true;
    });
    return ()=>handler.remove();
  },[hidden,device,draft,busy,leave]);
  return <SafeAreaView style={[style.safe,hidden&&{display:"none"}]}>
    <View style={style.header}>
      <Pressable accessibilityRole="button" style={[s.hit,s.row]} disabled={busy&&!draft}
        onPress={draft?()=>setSelection(""):leave}>
        <Icon name="chevronBack" color={p.blue}/><Text style={[s.bold,{color:p.blue}]}>{draft?"Tournées":"Carnet local"}</Text>
      </Pressable>
      <NetworkLabel connection={connection}/>
    </View>
    <KeyboardAvoidingView style={s.grow} behavior={Platform.OS==="ios"?"padding":undefined}>
    <ScrollView ref={page} key={selection || owner} keyboardShouldPersistTaps="handled"
      keyboardDismissMode={Platform.OS==="ios"?"interactive":"on-drag"} contentContainerStyle={style.page}>
    {issue?<Info icon="alert" text={issue}/>:null}
    {notice?<Text style={s.sub} accessibilityLiveRegion="polite">{notice}</Text>:null}
    {!owner?<><View style={[s.card,{aspectRatio:360/136}]}><Bridge/></View>
      <Title over="INFRAGUARD" title="Mes tournées" sub="Connectez-vous avec votre compte professionnel pour préparer vos inspections hors ligne." />
      {restartEnabled&&!device&&<Button secondary icon="book" label="Reprendre hors connexion sur cet appareil" disabled={busy} action={()=>void restoreOffline()}/>}
      {offline&&!restartEnabled&&!device&&<Info icon="offline" text="Connectez-vous en ligne pour préparer les tournées. Le carnet local reste disponible."/>}
      {auth}</>:
    !draft?<><Title over={operator} title="Espace terrain" />
      <View style={style.card}>
        <View style={s.row}>
          <View style={[style.statusIcon,(offline||conflicts>0)&&{backgroundColor:p.peach}]}>
            <Icon name={offline?"offline":conflicts?"alert":pending?"upload":"cloud"} size={20}
              color={offline||conflicts?p.rust:p.blue}/>
          </View>
          <View style={s.grow}>
            <Text style={s.bold}>{pending ? pending+(pending===1?" envoi en attente":" envois en attente"):
              disconnected?"Compte à reconnecter":offline?"Travail hors ligne":"Synchronisation automatique"}</Text>
            <Text accessibilityLiveRegion="polite" style={s.sub}>{syncText}</Text>
          </View>
          {!disconnected&&!offline&&<Pressable accessibilityRole="button" accessibilityLabel="Actualiser"
            disabled={busy||phase==="running"} accessibilityState={{busy:phase==="running",disabled:busy||phase==="running"}}
            style={({pressed})=>[style.refresh,pressed&&{backgroundColor:p.tint}]} onPress={wake}>
            {phase==="running"?<ActivityIndicator color={p.blue}/>:<Icon name="sync" color={p.blue} size={21}/>}
          </Pressable>}
        </View>
        {conflicts>0&&<Info icon="alert" text={conflicts===1?"Un envoi nécessite votre vérification.":conflicts+" envois nécessitent votre vérification."}/>}
        {disconnected&&auth}
      </View>
      {!canAccess&&phase!=="running"?<Info icon="offline" text="Vérifiez vos droits en ligne pour ouvrir les dossiers. Vos saisies et preuves locales sont conservées."/>:null}
      {canAccess&&repairs.enabled&&<View style={s.segment}>
        {[false,true].map(value=><Pressable key={String(value)} accessibilityRole="tab" accessibilityState={{selected:value===work}}
          style={[style.answer,value===work&&style.on]} onPress={()=>{setWork(value);setNotice("");setIssue("");}}>
          <Text style={[style.answerText,value===work&&{color:p.blue}]}>{value?"Réparations"+(activeRepairs?" · "+activeRepairs:""):"Tournées"}</Text>
        </Pressable>)}
      </View>}
      {work&&canAccess&&repairs.enabled&&<FieldRepairs repairs={repairs} busy={busy} task={task} wake={wake}
        online={!disconnected&&!offline} assertAccess={assertAccess}/>}
      {!work&&canAccess&&visible.size===0?<EmptyState icon="book" title="Aucune tournée affectée" text="Vos prochaines inspections apparaîtront après synchronisation."/>:null}
      {!work&&visible.size>0&&<FieldRounds missions={visible.values()} stateOf={item=>({
        saved:!!drafts[item.id]&&hasUsableCopy(drafts[item.id],Date.now())&&!hasNewCorrection(drafts[item.id],item),
        state:drafts[item.id]?.job?.state,
      })} busy={busy} online={!offline&&!disconnected} preparing={preparing} open={id=>void open(id)}/>}
      <Button secondary icon="person" label={options?"Fermer les options":"Compte et stockage"} action={()=>setOptions(!options)}/>
      {options&&<View style={style.card}>
        {forget}
        <Button secondary icon="remove" label="Retirer les copies serveur préchargées" disabled={locked} action={()=>void task(async()=>{
          downloads.current=false;setAutoDownload(false);
          const removed=await prune(owner,indexRef.current.unavailable,true);
          setNotice(removed?"Copies serveur retirées. Les saisies et preuves locales sont conservées.":"Aucune copie serveur à retirer.");
        })}/>
        {!autoDownload&&<Button secondary icon="cloud" label="Reprendre les téléchargements" disabled={busy} action={()=>{
          downloads.current=true;setAutoDownload(true);wake();
        }}/>}
        {restartEnabled?<Button secondary icon="book" label="Désactiver la reprise hors connexion" disabled={locked} action={()=>void disableRestart()}/>
          :!disconnected?<Button secondary icon="book" label="Activer la reprise sur cet appareil personnel" disabled={locked||offline} action={()=>void enableRestart()}/>:null}
        <Button secondary icon="back" label="Fermer la session connectée" disabled={locked} action={()=>void signOut()}/>
      </View>}</>:
    <><Title over={draft.bundle.mission.siteName} title={draft.bundle.mission.equipmentName} sub={[draft.bundle.mission.equipmentCode,draft.bundle.mission.roundName,"Checklist v"+draft.bundle.mission.checklistVersion].filter(Boolean).join(" · ")} />
      <Bar value={draft.controls.filter(c=>c.answer).length} total={draft.controls.length}/>
      {(draft.job?.state==="queued"||phase==="retry")&&<Info icon="sync" text={syncText}/>}
      {draft.correctionReason&&!draft.job?<Info icon="alert" text={"Correction demandée · "+draft.correctionReason}/>:null}
      {draft.bundle.history.length>0?<View style={style.card}><Text style={style.heading}>Inspections précédentes</Text>
        {draft.bundle.history.map(h=><Text key={h.missionId} style={s.sub}>{new Date(h.approvedAt).toLocaleDateString("fr-MA")} · v{h.revision}</Text>)}</View>:null}
      {draft.controls.map((control,index)=><View key={control.code} style={style.card}>
        <Micro>CONTRÔLE {index+1} / {draft.controls.length}{draft.bundle.items[index].required?" · REQUIS":""}</Micro>
        <Text style={style.heading}>{draft.bundle.items[index].label}</Text>
        <View style={style.answers}>{Object.entries(answers).map(([key,label])=><Pressable key={key}
          accessibilityRole="button" accessibilityState={{selected:control.answer===key}} disabled={busy||!canEdit}
          style={[style.answer,control.answer===key&&style.on,control.answer===key&&key==="FAIL"&&{backgroundColor:p.peach}]}
          onPress={()=>edit(index,{answer:key as FieldAnswer})}>
          <Text style={[style.answerText,control.answer===key&&{fontWeight:"700",color:key==="FAIL"?p.rust:p.blue}]}>{label}</Text></Pressable>)}</View>
        <TextInput accessibilityLabel="Commentaire" placeholder="Commentaire" multiline value={control.note} maxLength={3000}
          style={style.input} editable={!busy&&canEdit} onChangeText={note=>edit(index,{note})}/>
        {draft.bundle.items[index].photoRequired&&<Text style={s.bold}>Photo requise</Text>}
        {canEdit&&<View style={[s.row,{flexWrap:"wrap"}]}>
          <View style={s.grow}><Button secondary icon="camera" label="Photo" disabled={busy} action={()=>void addPhoto(index,true)}/></View>
          <View style={s.grow}><Button secondary icon="files" label="Galerie" disabled={busy} action={()=>void addPhoto(index,false)}/></View>
        </View>}
        {draft.photoCounts?.[control.code]?<Text style={s.sub}>{"Preuves déjà reçues · "+draft.photoCounts[control.code]}</Text>:null}
        {draft.previous&&Object.hasOwn(draft.previous.photos,control.code)&&draft.previous.photos[control.code].map(photo=>
          <PhotoView key={photo.fileKey} photo={{...photo,file:photo.fileKey}}/>)}
        {control.photos.map((photo,photoIndex)=>{
          const editMarks=(marks:typeof photo.marks)=>edit(index,{photos:control.photos.map((current,i)=>i===photoIndex?{...current,marks}:current)});
          return <React.Fragment key={photo.fileKey}>
            <PhotoView photo={{...photo,file:photo.fileKey}}
              addMark={canEdit&&!busy&&photo.marks.length<100?mark=>editMarks([...photo.marks,mark]):undefined}/>
            {canEdit&&<>
              <Text style={s.sub}>{photo.marks.length>=100?"Limite de 100 repères atteinte.":"Touchez la photo pour placer un repère."}</Text>
              {photo.marks.length>0&&<Button secondary icon="back" label="Annuler le dernier repère" disabled={busy} action={()=>editMarks(photo.marks.slice(0,-1))}/>}
              <Button secondary icon="remove" label="Retirer cette photo" disabled={busy} action={()=>void removePhoto(index,photo.fileKey)}/>
            </>}
          </React.Fragment>;
        })}
        {canEdit&&<Button secondary icon="target" label="Relever la position" disabled={busy} action={()=>void gps(index)}/>}
        {control.position?<Text style={s.sub}>Position enregistrée · {control.position.accuracy??"?"} m</Text>:null}
      </View>)}
      {draft.job?.state==="conflict"?<>
        <Info icon="offline" text="L’envoi est arrêté. Les saisies restent sur cet appareil."/>
        {!recovery&&<Button label="Comparer avec la version serveur" disabled={locked||disconnected||offline} action={()=>void reviewConflict()}/>}
        {canCorrect(draft.job.failedStatus)?<Button label="Revoir les éléments non envoyés" disabled={locked||disconnected||offline} action={()=>void reopenDraft()}/>:null}
        {recovery&&recovery.snapshot.missionId===selection?<View style={style.card}>
          <Text style={style.heading}>Comparer les réponses avant la reprise</Text>
          <Text style={s.sub}>Les opérations déjà confirmées ne sont pas renvoyées. Une réponse serveur n’est remplacée que si vous choisissez la réponse locale.</Text>
          {draft.job.steps.flatMap(step=>{
            if(step.type!=="observe")return [];
            const remote=recovery.snapshot.observations.find(r=>r.item_code===step.code);
            if(!remote)return [];
            const label=draft.bundle.items.find(i=>i.code===step.code)?.label??step.code;
            return [<View key={step.id} style={style.card}>
              <Text style={style.heading}>{label}</Text>
              <Text style={s.sub}>Sur le serveur : {answers[remote.answer]} · {remote.note||"Sans commentaire"}
                {remote.latitude!=null?" · GPS "+remote.latitude+", "+remote.longitude:""}</Text>
              <Text style={s.sub}>Sur cet appareil : {answers[step.answer]} · {step.note||"Sans commentaire"}
                {step.position?" · GPS "+step.position.latitude+", "+step.position.longitude:""}</Text>
              {(["server","local"] as const).map(choice=><Pressable key={choice} accessibilityRole="button"
                accessibilityState={{selected:recovery.choices[step.code]===choice}} disabled={busy}
                onPress={()=>setRecovery({...recovery,choices:{...recovery.choices,[step.code]:choice}})}
                style={[s.row,style.choice,recovery.choices[step.code]===choice&&style.selectedChoice]}>
                <Text style={[s.sub,s.grow,{color:p.ink},recovery.choices[step.code]===choice&&{fontWeight:"700",color:p.blue}]}>
                  {choice==="server"?"Conserver la réponse serveur":"Garder ma réponse locale"}
                </Text>
                {recovery.choices[step.code]===choice&&<Icon name="check" size={18} color={p.blue}/>}
              </Pressable>)}
            </View>];
          })}
          <Button label="Préparer la reprise" disabled={locked||draft.job.steps.some(step=>step.type==="observe" &&
            recovery.snapshot.observations.some(r=>r.item_code===step.code)&&!Object.hasOwn(recovery.choices,step.code))}
            action={()=>void queueRecovery()}/>
          <Button secondary icon="close" label="Fermer la comparaison" disabled={busy} action={()=>setRecovery(null)}/>
        </View>:null}
      </>:
      draft.job?.state==="received"?<><Text style={s.sub}>Réception confirmée par le serveur.</Text><Button label="Vérifier les corrections demandées" disabled={locked||disconnected||offline} action={()=>void reopenDraft()}/></>:
      ["ASSIGNED","IN_PROGRESS","CORRECTION_REQUIRED"].includes(draft.bundle.mission.status)?
      draft.job?<Text style={s.sub}>En attente de synchronisation automatique.</Text>:
      <Button label="Terminer l’inspection" disabled={busy} action={()=>void submit()}/>:null}
    </>}
  </ScrollView></KeyboardAvoidingView></SafeAreaView>;
}
const style=StyleSheet.create({
  safe:{flex:1,backgroundColor:p.paper},
  header:{...s.between,backgroundColor:p.white,borderBottomWidth:1,borderColor:p.line,minHeight:60,paddingHorizontal:17},
  page:{padding:18,paddingBottom:44,gap:16},
  statusIcon:{width:38,height:38,alignItems:"center",justifyContent:"center",backgroundColor:p.tint,borderRadius:12},
  refresh:{width:44,height:44,alignItems:"center",justifyContent:"center",borderRadius:13,borderColor:p.line,borderWidth:1},
  card:{...s.card,...s.inner},heading:{...s.heading},
  answers:{...s.segment},
  answer:{flexGrow:1,minHeight:44,justifyContent:"center",padding:7,borderRadius:10},
  choice:{minHeight:48,padding:10,borderRadius:10,borderWidth:1,borderColor:p.line},
  selectedChoice:{backgroundColor:p.tint,borderColor:p.blue},
  answerText:{textAlign:"center",fontSize:14,fontWeight:"600",color:p.ink},
  on:{backgroundColor:p.white,boxShadow:"0 1px 4px rgba(20,52,68,.15)"},
  input:{...s.input,...s.body,minHeight:80,textAlignVertical:"top"},
});
