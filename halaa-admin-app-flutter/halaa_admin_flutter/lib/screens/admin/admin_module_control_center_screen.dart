import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

class AdminModuleControlCenterScreen extends StatefulWidget {
  final String apiBaseUrl;
  final String adminBearerToken;

  const AdminModuleControlCenterScreen({
    super.key,
    required this.apiBaseUrl,
    required this.adminBearerToken,
  });

  @override
  State<AdminModuleControlCenterScreen> createState() =>
      _AdminModuleControlCenterScreenState();
}

class _AdminModuleControlCenterScreenState
    extends State<AdminModuleControlCenterScreen> {
  static const List<String> _domains = [
    'all',
    'core',
    'voice_rooms',
    'finance_commerce',
    'design_appearance',
    'social',
    'games_levels',
    'admin_operations',
  ];

  bool _loading = true;
  String? _error;
  String _selectedDomain = 'all';
  String _appVersion = '';
  List<Map<String, dynamic>> _modules = [];
  List<Map<String, dynamic>> _syncJobs = [];

  @override
  void initState() {
    super.initState();
    _loadModules();
  }

  Map<String, String> get _headers => {
        'Authorization': 'Bearer ${widget.adminBearerToken}',
        'Content-Type': 'application/json',
      };

  Future<void> _loadModules() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final query = _selectedDomain == 'all' ? '' : '?domain=$_selectedDomain';
      final uri = Uri.parse('${widget.apiBaseUrl}/api/v1/admin/modules$query');
      final response = await http.get(uri, headers: _headers);
      if (response.statusCode != 200) {
        throw Exception('HTTP ${response.statusCode}: ${response.body}');
      }
      final data = jsonDecode(response.body) as Map<String, dynamic>;
      final list = (data['modules'] as List<dynamic>? ?? [])
          .cast<Map<String, dynamic>>();
      setState(() {
        _appVersion = data['applicationVersion']?.toString() ?? '';
        _modules = list;
        _loading = false;
      });
      try { final syncUri = Uri.parse('${widget.apiBaseUrl}/api/v1/admin/database/sync-status'); final syncResponse = await http.get(syncUri, headers: _headers); if (syncResponse.statusCode == 200) { final syncData = jsonDecode(syncResponse.body) as Map<String, dynamic>; final jobs = (syncData['jobs'] as List<dynamic>? ?? []).cast<Map<String, dynamic>>(); if (mounted) { setState(() { _syncJobs = jobs; }); } } } catch (_) {}
    } catch (e) {
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _sendModuleAction(String moduleId, String action, {bool? enabled}) async {
    try {
      final uri = Uri.parse('${widget.apiBaseUrl}/api/v1/admin/modules/$moduleId/action');
      final response = await http.post(
        uri,
        headers: _headers,
        body: jsonEncode({'action': action, if (enabled != null) 'enabled': enabled}),
      );
      final body = jsonDecode(response.body) as Map<String, dynamic>;
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(response.statusCode == 200 ? 'Updated $moduleId ($action)' : (body['error']?.toString() ?? 'Action failed'))),
      );
      if (response.statusCode == 200) await _loadModules();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Error: $e')));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  'Halla Module Control Center${_appVersion.isEmpty ? '' : ' ($_appVersion)'}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold),
                ),
              ),
              IconButton(
                visualDensity: VisualDensity.compact,
                icon: const Icon(Icons.refresh, size: 20),
                onPressed: _loadModules,
              ),
            ],
          ),
        ),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          child: Row(
            children: _domains.map((d) {
              final selected = d == _selectedDomain;
              return Padding(
                padding: const EdgeInsets.only(right: 6),
                child: ChoiceChip(
                  label: Text(d, style: const TextStyle(fontSize: 11)),
                  visualDensity: VisualDensity.compact,
                  selected: selected,
                  onSelected: (_) {
                    setState(() => _selectedDomain = d);
                    _loadModules();
                  },
                ),
              );
            }).toList(),
          ),
        ),
        Padding(padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4), child: Align(alignment: Alignment.centerLeft, child: Text('DB Sync Jobs: ${_syncJobs.length} | Ready: ${_syncJobs.where((j) => j['cutoverReady'] == true).length}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w500)))),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _error != null
                  ? Center(child: Padding(padding: const EdgeInsets.all(16), child: Text(_error!)))
                  : ListView.builder(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                      itemCount: _modules.length,
                      itemBuilder: (context, index) {
                        final mod = _modules[index];
                        final id = mod['id']?.toString() ?? '';
                        final isCritical = mod['critical'] == true;
                        final isEnabled = mod['enabled'] == true;
                        final inMaintenance = mod['maintenanceMode'] == true;
                        final metrics = (mod['metrics'] as Map<String, dynamic>?) ?? {};
                        return Card(
                          margin: const EdgeInsets.only(bottom: 8),
                          child: Padding(
                            padding: const EdgeInsets.all(12),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    Expanded(
                                      child: Text(
                                        '${mod['name']} (v${mod['version']})',
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13.5),
                                      ),
                                    ),
                                    if (!isCritical)
                                      IconButton(
                                        visualDensity: VisualDensity.compact,
                                        icon: Icon(isEnabled ? Icons.pause_circle_outline : Icons.play_circle_outline, size: 20),
                                        onPressed: () => _sendModuleAction(id, isEnabled ? 'disable' : 'enable'),
                                      ),
                                    IconButton(
                                      visualDensity: VisualDensity.compact,
                                      icon: Icon(Icons.build_circle_outlined, size: 20, color: inMaintenance ? Colors.orange : null),
                                      onPressed: () => _sendModuleAction(id, 'maintenance', enabled: !inMaintenance),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 6),
                                Wrap(
                                  spacing: 6,
                                  runSpacing: 4,
                                  children: [
                                    Chip(label: Text('${mod['domain']}', style: const TextStyle(fontSize: 11)), visualDensity: VisualDensity.compact),
                                    Chip(label: Text('${mod['schema']}', style: const TextStyle(fontSize: 11)), visualDensity: VisualDensity.compact),
                                    Chip(label: Text('${mod['status']}', style: const TextStyle(fontSize: 11)), visualDensity: VisualDensity.compact),
                                    Chip(label: Text('Ops: ${metrics['operations'] ?? 0} | Err: ${metrics['errors'] ?? 0}', style: const TextStyle(fontSize: 11)), visualDensity: VisualDensity.compact),
                                  ],
                                ),
                              ],
                            ),
                          ),
                        );
                      },
                    ),
        ),
      ],
    );
  }
}
