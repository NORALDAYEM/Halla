import 'package:material_ui/material_ui.dart';

import 'robot_api_service.dart';
import 'robot_models.dart';

class AdminRobotControlTab extends StatefulWidget {
  const AdminRobotControlTab({
    super.key,
    required this.apiBaseUrl,
    required this.adminBearerToken,
  });

  final String apiBaseUrl;
  final String adminBearerToken;

  @override
  State<AdminRobotControlTab> createState() => _AdminRobotControlTabState();
}

class _AdminRobotControlTabState extends State<AdminRobotControlTab> {
  late RobotApiService _api;
  bool _loading = true;
  bool _saving = false;
  String? _error;

  RobotTelemetry? _telemetry;
  RobotPolicy? _policy;
  List<RobotAccount> _bots = const <RobotAccount>[];

  String? _selectedBotId;
  RobotManualActionType _selectedAction = RobotManualActionType.enterRoom;
  final TextEditingController _roomIdController = TextEditingController();
  final TextEditingController _messageController = TextEditingController();

  @override
  void initState() {
    super.initState();
    _api = RobotApiService(
      apiBaseUrl: widget.apiBaseUrl,
      adminBearerToken: widget.adminBearerToken,
    );
    _loadAll();
  }

  @override
  void didUpdateWidget(covariant AdminRobotControlTab oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.apiBaseUrl != widget.apiBaseUrl ||
        oldWidget.adminBearerToken != widget.adminBearerToken) {
      _api = RobotApiService(
        apiBaseUrl: widget.apiBaseUrl,
        adminBearerToken: widget.adminBearerToken,
      );
      _loadAll();
    }
  }

  @override
  void dispose() {
    _roomIdController.dispose();
    _messageController.dispose();
    super.dispose();
  }

  Future<void> _loadAll() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait<dynamic>(<Future<dynamic>>[
        _api.fetchTelemetry(),
        _api.fetchPolicy(),
        _api.fetchBots(),
      ]);
      if (!mounted) return;
      final telemetry = results[0] as RobotTelemetry;
      final policy = results[1] as RobotPolicy;
      final bots = results[2] as List<RobotAccount>;
      setState(() {
        _telemetry = telemetry;
        _policy = policy;
        _bots = bots;
        if (_selectedBotId == null && bots.isNotEmpty) {
          _selectedBotId = bots.first.id;
        } else if (bots.every((b) => b.id != _selectedBotId)) {
          _selectedBotId = bots.isNotEmpty ? bots.first.id : null;
        }
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _updatePolicy(RobotPolicy nextPolicy) async {
    setState(() => _saving = true);
    try {
      final updated = await _api.updatePolicy(nextPolicy);
      if (!mounted) return;
      setState(() {
        _policy = updated;
        _saving = false;
      });
      _showSnack('Robot policy updated');
      await _refreshTelemetry();
    } catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      _showSnack('Failed to update policy: $e', isError: true);
    }
  }

  Future<void> _refreshTelemetry() async {
    try {
      final telemetry = await _api.fetchTelemetry();
      if (!mounted) return;
      setState(() => _telemetry = telemetry);
    } catch (_) {}
  }

  Future<void> _toggleBotEnabled(RobotAccount bot, bool enabled) async {
    setState(() => _saving = true);
    try {
      final updated = await _api.updateBot(bot.id, <String, dynamic>{
        'enabled': enabled,
      });
      if (!mounted) return;
      setState(() {
        _bots = _bots.map((b) => b.id == updated.id ? updated : b).toList();
        _saving = false;
      });
      _showSnack('Updated bot ${updated.displayName}');
      await _refreshTelemetry();
    } catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      _showSnack('Failed to update bot: $e', isError: true);
    }
  }

  Future<void> _openCreateBotDialog() async {
    final nameCtrl = TextEditingController();
    final handleCtrl = TextEditingController();
    RobotPersonaType persona = RobotPersonaType.welcomer;

    final created = await showDialog<bool>(
      context: context,
      builder: (dialogContext) {
        return StatefulBuilder(
          builder: (ctx, setDialogState) {
            return AlertDialog(
              title: const Text('Create Robot Account'),
              content: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    TextField(
                      controller: nameCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Display Name',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: handleCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Handle',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 12),
                    DropdownButton<RobotPersonaType>(
                      value: persona,
                      isExpanded: true,
                      items: RobotPersonaType.values
                          .map(
                            (p) => DropdownMenuItem<RobotPersonaType>(
                              value: p,
                              child: Text(p.apiValue),
                            ),
                          )
                          .toList(),
                      onChanged: (val) {
                        if (val != null) {
                          setDialogState(() => persona = val);
                        }
                      },
                    ),
                  ],
                ),
              ),
              actions: <Widget>[
                TextButton(
                  onPressed: () => Navigator.of(dialogContext).pop(false),
                  child: const Text('Cancel'),
                ),
                ElevatedButton(
                  onPressed: () => Navigator.of(dialogContext).pop(true),
                  child: const Text('Create'),
                ),
              ],
            );
          },
        );
      },
    );

    final name = nameCtrl.text.trim();
    final handle = handleCtrl.text.trim();
    nameCtrl.dispose();
    handleCtrl.dispose();

    if (created != true || name.isEmpty || handle.isEmpty) return;

    setState(() => _saving = true);
    try {
      final newBot = await _api.createBot(
        RobotAccount(
          id: '',
          displayName: name,
          handle: handle,
          persona: persona,
          status: RobotStatus.active,
          enabled: true,
          autoYieldMic: true,
        ),
      );
      if (!mounted) return;
      setState(() {
        _bots = <RobotAccount>[..._bots, newBot];
        _selectedBotId ??= newBot.id;
        _saving = false;
      });
      _showSnack('Created bot ${newBot.displayName}');
      await _refreshTelemetry();
    } catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      _showSnack('Failed to create bot: $e', isError: true);
    }
  }

  Future<void> _sendManualAction() async {
    final botId = _selectedBotId;
    if (botId == null || botId.isEmpty) {
      _showSnack('Select a bot first', isError: true);
      return;
    }
    setState(() => _saving = true);
    try {
      final roomId = _roomIdController.text.trim();
      final message = _messageController.text.trim();
      await _api.sendManualAction(
        botId,
        RobotManualActionRequest(
          action: _selectedAction,
          roomId: roomId.isEmpty ? null : roomId,
          message: message.isEmpty ? null : message,
        ),
      );
      if (!mounted) return;
      setState(() => _saving = false);
      _showSnack('Manual action sent (${_selectedAction.apiValue})');
      await _loadAll();
    } catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      _showSnack('Failed to send action: $e', isError: true);
    }
  }

  void _showSnack(String text, {bool isError = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(text),
        backgroundColor: isError ? Colors.red.shade700 : Colors.green.shade700,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Text(
                'Failed to load robot data:\n$_error',
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 12),
              ElevatedButton.icon(
                onPressed: _loadAll,
                icon: const Icon(Icons.refresh),
                label: const Text('Retry'),
              ),
            ],
          ),
        ),
      );
    }

    final telemetry = _telemetry;
    final policy = _policy;

    return RefreshIndicator(
      onRefresh: _loadAll,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: <Widget>[
          Row(
            children: <Widget>[
              const Expanded(
                child: Text(
                  'AI Robot Control',
                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
                ),
              ),
              if (_saving)
                const Padding(
                  padding: EdgeInsets.symmetric(horizontal: 12),
                  child: SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  ),
                ),
              ElevatedButton.icon(
                onPressed: _saving ? null : _loadAll,
                icon: const Icon(Icons.refresh),
                label: const Text('Refresh'),
              ),
            ],
          ),
          const SizedBox(height: 16),
          if (telemetry != null) _buildTelemetrySection(telemetry),
          const SizedBox(height: 16),
          if (policy != null) _buildPolicySection(policy),
          const SizedBox(height: 16),
          _buildManualActionSection(),
          const SizedBox(height: 16),
          _buildBotsSection(),
        ],
      ),
    );
  }

  Widget _buildTelemetrySection(RobotTelemetry t) {
    return Wrap(
      spacing: 12,
      runSpacing: 12,
      children: <Widget>[
        _metricCard('Total Bots', '${t.totalBots}', Icons.smart_toy),
        _metricCard('Active Bots', '${t.activeBots}', Icons.bolt),
        _metricCard('In Rooms', '${t.botsInRooms}', Icons.meeting_room),
        _metricCard('On Mic', '${t.botsOnMic}', Icons.mic),
        _metricCard('Messages (1h)', '${t.messagesSentLastHour}', Icons.chat),
        _metricCard('Mic Yields Today', '${t.micYieldsToday}', Icons.pan_tool),
        _metricCard(
          'Crowding',
          '${t.crowdingLevel} (${(t.crowdingRatio * 100).toStringAsFixed(0)}%)',
          Icons.groups,
        ),
        _metricCard(
          'Peak Hour',
          t.isPeakHourNow ? 'Yes' : 'No',
          Icons.schedule,
        ),
      ],
    );
  }

  Widget _metricCard(String title, String value, IconData icon) {
    return SizedBox(
      width: 190,
      child: Card(
        elevation: 1,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Icon(icon, color: Colors.blue),
              const SizedBox(height: 8),
              Text(
                value,
                style: const TextStyle(
                  fontSize: 18,
                  fontWeight: FontWeight.bold,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                title,
                style: TextStyle(
                  fontSize: 12,
                  color: Colors.black.withValues(alpha: 0.65),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildPolicySection(RobotPolicy policy) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            const Text(
              'Robot Policies',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 8),
            SwitchListTile(
              title: const Text('System Enabled'),
              value: policy.systemEnabled,
              onChanged: _saving
                  ? null
                  : (v) => _updatePolicy(policy.copyWith(systemEnabled: v)),
            ),
            SwitchListTile(
              title: const Text('Auto Yield Mic'),
              value: policy.autoYieldMic,
              onChanged: _saving
                  ? null
                  : (v) => _updatePolicy(policy.copyWith(autoYieldMic: v)),
            ),
            SwitchListTile(
              title: const Text('Yield on Real User Request'),
              value: policy.yieldOnRealUserRequest,
              onChanged: _saving
                  ? null
                  : (v) => _updatePolicy(
                        policy.copyWith(yieldOnRealUserRequest: v),
                      ),
            ),
            SwitchListTile(
              title: const Text('Pause Bots During High Crowding'),
              value: policy.pauseBotsDuringHighCrowding,
              onChanged: _saving
                  ? null
                  : (v) => _updatePolicy(
                        policy.copyWith(pauseBotsDuringHighCrowding: v),
                      ),
            ),
            const SizedBox(height: 8),
            Text(
              'Max bots/room: ${policy.maxBotsPerRoom} | '
              'Crowding: ${(policy.crowdingThreshold * 100).toStringAsFixed(0)}% | '
              'TZ: ${policy.timezone}',
              style: TextStyle(
                fontSize: 13,
                color: Colors.black.withValues(alpha: 0.7),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildManualActionSection() {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            const Text(
              'Manual Action',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 12),
            if (_bots.isEmpty)
              const Text('No bots available.')
            else ...<Widget>[
              DropdownButton<String>(
                value: _selectedBotId,
                isExpanded: true,
                items: _bots
                    .map(
                      (b) => DropdownMenuItem<String>(
                        value: b.id,
                        child: Text('${b.displayName} (@${b.handle})'),
                      ),
                    )
                    .toList(),
                onChanged: (val) => setState(() => _selectedBotId = val),
              ),
              const SizedBox(height: 12),
              DropdownButton<RobotManualActionType>(
                value: _selectedAction,
                isExpanded: true,
                items: RobotManualActionType.values
                    .map(
                      (a) => DropdownMenuItem<RobotManualActionType>(
                        value: a,
                        child: Text(a.apiValue),
                      ),
                    )
                    .toList(),
                onChanged: (val) {
                  if (val != null) {
                    setState(() => _selectedAction = val);
                  }
                },
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _roomIdController,
                decoration: const InputDecoration(
                  labelText: 'Room ID (optional)',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _messageController,
                decoration: const InputDecoration(
                  labelText: 'Message (optional)',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              ElevatedButton.icon(
                onPressed: _saving ? null : _sendManualAction,
                icon: const Icon(Icons.send),
                label: const Text('Send Action'),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildBotsSection() {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Row(
              children: <Widget>[
                const Expanded(
                  child: Text(
                    'Bots List',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                  ),
                ),
                ElevatedButton.icon(
                  onPressed: _saving ? null : _openCreateBotDialog,
                  icon: const Icon(Icons.add),
                  label: const Text('Add Bot'),
                ),
              ],
            ),
            const SizedBox(height: 12),
            if (_bots.isEmpty)
              const Text('No bots registered.')
            else
              ..._bots.map(
                (bot) => Container(
                  margin: const EdgeInsets.only(bottom: 8),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(8),
                    color: Colors.grey.withValues(alpha: 0.08),
                  ),
                  child: Row(
                    children: <Widget>[
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: <Widget>[
                            Text(
                              '${bot.displayName} (@${bot.handle})',
                              style: const TextStyle(
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              'Persona: ${bot.persona.apiValue} | '
                              'Status: ${bot.status.apiValue} | '
                              'Messages: ${bot.messagesSent}',
                              style: const TextStyle(fontSize: 12),
                            ),
                          ],
                        ),
                      ),
                      Switch(
                        value: bot.enabled,
                        onChanged: _saving
                            ? null
                            : (v) => _toggleBotEnabled(bot, v),
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
