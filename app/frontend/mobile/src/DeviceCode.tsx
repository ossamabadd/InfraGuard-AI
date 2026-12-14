import React, { useState } from "react";
import { Linking, Text } from "react-native";
import type { DeviceChallenge } from "./portalSync";
import { Button, Info, p, s } from "./ui";

export function DeviceCode({device}: {device: DeviceChallenge}) {
  const [failed, setFailed] = useState(false);
  return <>
    <Text style={s.body}>Ouvrez la page de connexion sur ce téléphone ou un autre appareil. Saisissez le code puis revenez dans InfraGuard.</Text>
    <Text selectable style={{fontSize:26,fontWeight:"700",letterSpacing:3,color:p.ink,textAlign:"center"}}>{device.code}</Text>
    <Button label="Ouvrir la page de connexion" action={()=>void Linking.openURL(device.url).catch(()=>setFailed(true))}/>
    {failed && <Info icon="alert" text="Copiez le lien et ouvrez-le dans votre navigateur."/>}
    <Text selectable style={s.sub}>{device.url}</Text>
  </>;
}
