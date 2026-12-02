import 'package:material_ui/material_ui.dart';
import 'package:zego_uikit_prebuilt_live_audio_room/zego_uikit_prebuilt_live_audio_room.dart';

Widget buildHalaaRoomMiniOverlay(GlobalKey<NavigatorState> navigatorKey) {
  return ZegoUIKitPrebuiltLiveAudioRoomMiniOverlayPage(
    contextQuery: () => navigatorKey.currentState!.context,
  );
}
