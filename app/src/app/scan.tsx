import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { Banner, Button, P, Screen } from '../components/ui';
import { parseEventLink, parseServerLink } from '../core/links';

export default function Scan() {
  const [perm, requestPerm] = useCameraPermissions();
  const [bad, setBad] = useState<string | null>(null);
  const done = useRef(false);

  if (!perm) return <Screen><P muted>Starting camera…</P></Screen>;
  if (!perm.granted) {
    return (
      <Screen>
        <P>SmartNav needs the camera to read the QR code on your paper map.</P>
        <Button title="Allow camera" onPress={requestPerm} />
        <Button title="Type the event link instead" kind="secondary" onPress={() => router.replace('/add')} />
      </Screen>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView
        style={{ flex: 1 }}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={({ data }) => {
          if (done.current) return;
          const server = parseServerLink(data);
          if (server) {
            // A club's "add this server" code.
            done.current = true;
            router.replace({ pathname: '/server', params: { url: server } });
            return;
          }
          const link = parseEventLink(data);
          if (!link) {
            setBad(data);
            return;
          }
          done.current = true;
          router.replace({ pathname: '/join', params: { server: link.server, event: link.eventId } });
        }}
      />
      <View style={{ position: 'absolute', left: 16, right: 16, bottom: 32, gap: 10 }}>
        {bad ? <Banner kind="warn">That QR code isn’t a SmartNav event or club. Look for the code printed on the paper map.</Banner> : (
          <Banner kind="info">Point the camera at the QR code on your paper map, or a club’s code from its results website.</Banner>
        )}
      </View>
    </View>
  );
}
