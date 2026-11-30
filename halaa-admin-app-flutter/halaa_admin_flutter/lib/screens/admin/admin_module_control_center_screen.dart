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
  bool _loading = true;
  String? _error;
  String _appVersion = '';
  List<Map<String, dynamic>> _modules = [];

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
      final uri = Uri.parse('${widget.apiBaseUrl}/api/v1/admin/modules');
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
    return Scaffold(
      appBar: AppBar(
        title: Text('Halla Module Control Center ($_appVersion)'),
        actions: [IconButton(icon: const Icon(Icons.refresh), onPressed: _loadModules)],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Text(_error!))
              : ListView.builder(
                  itemCount: _modules.length,
                  itemBuilder: (context, index) {
                    final mod = _modules[index];
                    final id = mod['id']?.toString() ?? '';
                    final isCritical = mod['critical'] == true;
                    final isEnabled = mod['enabled'] == true;
                    final inMaintenance = mod['maintenanceMode'] == true;
                    final metrics = (mod['metrics'] as Map<String, dynamic>?) ?? {};
                    return Card(
                      margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                      child: ListTile(
                        title: Text('${mod['name']} (v${mod['version']})', style: const TextStyle(fontWeight: FontWeight.bold)),
                        subtitle: Text('Domain: ${mod['domain']} | Schema: ${mod['schema']} | Status: ${mod['status']} | Ops: ${metrics['operations'] ?? 0} | Errors: ${metrics['errors'] ?? 0}'),
                        trailing: Wrap(
                          spacing: 6,
                          children: [
                            if (!isCritical)
                              IconButton(
                                icon: Icon(isEnabled ? Icons.pause_circle_outline : Icons.play_circle_outline),
                                onPressed: () => _sendModuleAction(id, isEnabled ? 'disable' : 'enable'),
                              ),
                            IconButton(
                              icon: Icon(Icons.build_circle_outlined, color: inMaintenance ? Colors.orange : null),
                              onPressed: () => _sendModuleAction(id, 'maintenance', enabled: !inMaintenance),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
    );
  }
}
