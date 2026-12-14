import {randomUUID} from "expo-crypto";
import {File} from "expo-file-system";
import {ImageManipulator,SaveFormat} from "expo-image-manipulator";
import {launchCameraAsync,launchImageLibraryAsync,requestCameraPermissionsAsync} from "expo-image-picker";
import {keepPhoto} from "./media";

export async function takeFieldPhoto(camera:boolean,assertAccess:()=>void){
  if(camera&&!(await requestCameraPermissionsAsync()).granted)
    throw Error("Autorisez l’appareil photo ou choisissez un fichier dans la galerie.");
  const picker=camera?launchCameraAsync:launchImageLibraryAsync;
  const result=await picker({mediaTypes:["images"],quality:0.8});
  if(result.canceled)return;
  const asset=result.assets[0];
  const context=ImageManipulator.manipulate(asset.uri);
  try{
    if(Math.max(asset.width,asset.height)>1600)
      context.resize(asset.width>asset.height?{width:1600}:{height:1600});
    const rendered=await context.renderAsync();
    try{
      const image=await rendered.saveAsync({compress:0.75,format:SaveFormat.JPEG});
      if(new File(image.uri).size>2*1024*1024)throw Error("Choisissez une photo de moins de 2 Mo.");
      assertAccess();
      const id=randomUUID();
      const file=await keepPhoto({...asset,uri:image.uri,mimeType:"image/jpeg",fileName:"preuve.jpg"},id);
      return {file,id,width:image.width,height:image.height};
    }finally{rendered.release();}
  }finally{context.release();}
}
