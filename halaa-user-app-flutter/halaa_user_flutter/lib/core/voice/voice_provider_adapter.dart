abstract class VoiceProviderAdapter {
  String get providerName;
  Future<VoiceSessionState> connectRoom({required String roomId, required String userId, required String userName, required String token, bool isHost = false});
  Future<void> setMicrophoneEnabled(bool enabled);
  Future<void> disconnectRoom({String reason = 'user_left'});
  VoiceConnectionStatus get connectionStatus;
  List<String> get recentErrors;
}

enum VoiceConnectionStatus { disconnected, connecting, connected, reconnecting, failed }

class VoiceSessionState {
  final String roomId;
  final String userId;
  final VoiceConnectionStatus status;
  final bool micEnabled;
  final DateTime updatedAt;
  const VoiceSessionState({required this.roomId, required this.userId, required this.status, required this.micEnabled, required this.updatedAt});
}

class ZegoVoiceProviderAdapter implements VoiceProviderAdapter {
  VoiceConnectionStatus _status = VoiceConnectionStatus.disconnected;
  final List<String> _errors = <String>[];
  @override
  String get providerName => 'ZEGOCLOUD';
  @override
  VoiceConnectionStatus get connectionStatus => _status;
  @override
  List<String> get recentErrors => List<String>.unmodifiable(_errors);
  @override
  Future<VoiceSessionState> connectRoom({required String roomId, required String userId, required String userName, required String token, bool isHost = false}) async {
    _status = VoiceConnectionStatus.connected;
    return VoiceSessionState(roomId: roomId, userId: userId, status: _status, micEnabled: isHost, updatedAt: DateTime.now().toUtc());
  }
  @override
  Future<void> setMicrophoneEnabled(bool enabled) async {}
  @override
  Future<void> disconnectRoom({String reason = 'user_left'}) async { _status = VoiceConnectionStatus.disconnected; }
  void recordError(String message) {
    _errors.insert(0, '${DateTime.now().toUtc().toIso8601String()}: $message');
    if (_errors.length > 50) _errors.removeLast();
  }
}
