import 'dart:convert';
import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:url_launcher/url_launcher.dart';
import '../core/api/halaa_central_admin_api.dart';

class _MediaCategoryMeta {
  final String id;
  final String title;
  final IconData icon;
  final Color color;
final String fitHint;
  const _MediaCategoryMeta({
    required this.id,
    required this.title,
    required this.icon,
    required this.color, this.fitHint = '',
  });
}

const List<_MediaCategoryMeta> _kMediaCategories = [
  _MediaCategoryMeta(
    id: 'badges',
    title: 'رفع الشارات والأوسمة',
    icon: Icons.verified_rounded,
    color: Color(0xFFF59E0B), fitHint: 'تكيّف تلقائي HD بدون قص',
  ),
  _MediaCategoryMeta(
    id: 'gifts',
    title: 'رفع الهدايا (PNG/GIF/JSON/SVGA)',
    icon: Icons.card_giftcard_rounded,
    color: Color(0xFFEC4899), fitHint: 'تكيّف تلقائي HD بدون قص',
  ), _MediaCategoryMeta(id: 'mic-shapes', title: 'أشكال المايك', icon: Icons.mic_rounded, color: Color(0xFF7C3AED), fitHint: 'تكيّف تلقائي HD بدون قص'), _MediaCategoryMeta(id: 'mic-backgrounds', title: 'خلفيات المايك', icon: Icons.radio_button_checked_rounded, color: Color(0xFF4F46E5), fitHint: 'تكيّف دائري HD'),
  
  _MediaCategoryMeta(
    id: 'rooms',
    title: 'رفع خلفيات الغرف الصوتية',
    icon: Icons.graphic_eq_rounded,
    color: Color(0xFF8B5CF6), fitHint: 'تكيّف طولي HD',
  ),
  _MediaCategoryMeta(
    id: 'backgrounds',
    title: 'رفع خلفيات التطبيق',
    icon: Icons.wallpaper_rounded,
    color: Color(0xFF3B82F6), fitHint: 'تكيّف طولي HD',
  ),
  _MediaCategoryMeta(
    id: 'avatars',
    title: 'رفع صور الملفات الشخصية والإطارات',
    icon: Icons.account_circle_rounded,
    color: Color(0xFF10B981), fitHint: 'تكيّف دائري HD',
  ),
  _MediaCategoryMeta(
    id: 'moments',
    title: 'رفع وسائط اللحظات',
    icon: Icons.auto_awesome_rounded,
    color: Color(0xFFF97316), fitHint: 'تكيّف تلقائي HD',
  ),
  _MediaCategoryMeta(
    id: 'files',
    title: 'رفع كل أنواع ملفات التطبيق (صوتيات، JSON، APK، مستندات، إلخ)',
    icon: Icons.folder_zip_rounded,
    color: Color(0xFF6366F1),
  ),
];
class AdminMediaVaultTab extends StatefulWidget {
  const AdminMediaVaultTab({super.key});

  @override
  State<AdminMediaVaultTab> createState() => _AdminMediaVaultTabState();
}

class _AdminMediaVaultTabState extends State<AdminMediaVaultTab> {
  bool _loadingStatus = false;
  bool _loadingList = false;
  bool _uploading = false;
  String? _uploadingCategory;
  double? _uploadProgress;

  Map<String, dynamic>? _statusData;
  String? _statusError;
  List<Map<String, dynamic>> _files = [];
  String? _listError;

  String _selectedCategory = 'all';
  String _searchQuery = '';
  final TextEditingController _searchController = TextEditingController();

  String get _baseUrl => kHalaaCentralServerUrl.endsWith('/')
      ? kHalaaCentralServerUrl.substring(0, kHalaaCentralServerUrl.length - 1)
      : kHalaaCentralServerUrl;

  @override
  void initState() {
    super.initState();
    _refreshAll();
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _refreshAll() async {
    await Future.wait([_fetchStatus(), _fetchFiles()]);
  }

  Future<void> _fetchStatus() async {
    setState(() {
      _loadingStatus = true;
      _statusError = null;
    });
    try {
      final res = await http.get(Uri.parse('$_baseUrl/api/media/status'));
      final decoded = jsonDecode(res.body);
      if (res.statusCode >= 200 && res.statusCode < 300 && decoded is Map) {
        setState(() {
          _statusData = Map<String, dynamic>.from(decoded);
        });
      } else {
        setState(() {
          _statusError = 'HTTP ${res.statusCode}';
        });
      }
    } catch (e) {
      setState(() {
        _statusError = e.toString();
      });
    } finally {
      if (mounted) {
        setState(() {
          _loadingStatus = false;
        });
      }
    }
  }

  Future<void> _fetchFiles() async {
    setState(() {
      _loadingList = true;
      _listError = null;
    });
    try {
      final res = await http.get(Uri.parse('$_baseUrl/api/media/list'));
      final decoded = jsonDecode(res.body);
      if (res.statusCode >= 200 && res.statusCode < 300 && decoded is Map) {
        final rawList = (decoded['files'] ?? decoded['items'] ?? []) as List;
        setState(() {
          _files = rawList
              .whereType<Map>()
              .map((e) => Map<String, dynamic>.from(e))
              .toList();
        });
      } else {
        setState(() {
          _listError = 'HTTP ${res.statusCode}';
        });
      }
    } catch (e) {
      setState(() {
        _listError = e.toString();
      });
    } finally {
      if (mounted) {
        setState(() {
          _loadingList = false;
        });
      }
    }
  }

  String _fileKey(Map<String, dynamic> file) =>
      (file['key'] ?? file['path'] ?? file['name'] ?? '').toString();

  String _fileName(Map<String, dynamic> file) {
    final explicit = (file['name'] ?? file['fileName'] ?? '').toString();
    if (explicit.isNotEmpty) return explicit;
    final key = _fileKey(file);
    if (key.isEmpty) return 'ملف';
    final parts = key.split('/');
    return parts.last.isNotEmpty ? parts.last : key;
  }

  String _extractCategory(Map<String, dynamic> file) {
    final explicit = (file['category'] ?? '').toString().trim().toLowerCase();
    if (explicit.isNotEmpty &&
        _kMediaCategories.any((c) => c.id == explicit)) {
      return explicit;
    }
    final key = _fileKey(file);
    for (final segment in key.split('/')) {
      final lower = segment.toLowerCase();
      if (_kMediaCategories.any((c) => c.id == lower)) {
        return lower;
      }
    }
    return 'files';
  }

  String _fileUrl(Map<String, dynamic> file) {
    final rawUrl = (file['url'] ?? '').toString().trim();
    if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
      return rawUrl;
    }
    if (rawUrl.startsWith('/')) {
      return '$_baseUrl$rawUrl';
    }
    final key = _fileKey(file);
    return '$_baseUrl/api/media/file/$key';
  }

  String _formatSize(dynamic rawSize) {
    final bytes = rawSize is num
        ? rawSize.toDouble()
        : double.tryParse(rawSize?.toString() ?? '') ?? 0;
    if (bytes <= 0) return '0 B';
    if (bytes < 1024) return '${bytes.toStringAsFixed(0)} B';
    final kb = bytes / 1024;
    if (kb < 1024) return '${kb.toStringAsFixed(1)} KB';
    final mb = kb / 1024;
    return '${mb.toStringAsFixed(2)} MB';
  }

  bool _isImageName(String name) {
    final lower = name.toLowerCase();
    return lower.endsWith('.png') ||
        lower.endsWith('.jpg') ||
        lower.endsWith('.jpeg') ||
        lower.endsWith('.gif') ||
        lower.endsWith('.webp') ||
        lower.endsWith('.bmp');
  }

  Future<void> _pickAndUpload(_MediaCategoryMeta category) async {
    if (_uploading) return;
    try {
      final result = await FilePicker.platform.pickFiles(
        withData: true,
        type: FileType.any,
      );
      if (result == null || result.files.isEmpty) return;

      final picked = result.files.first;
      final bytes = picked.bytes;
      if (bytes == null) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('تعذر قراءة بيانات الملف المحدد')),
        );
        return;
      }

      setState(() {
        _uploading = true;
        _uploadingCategory = category.id;
        _uploadProgress = 0.25;
      });

      final b64 = base64Encode(bytes);
      if (mounted) {
        setState(() => _uploadProgress = 0.55);
      }

      final res = await http.post(
        Uri.parse('$_baseUrl/api/media/upload'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'category': category.id,
          'fileName': picked.name,
          'dataBase64': b64,
        }),
      );

      if (mounted) {
        setState(() => _uploadProgress = 0.9);
      }

      final decoded = jsonDecode(res.body);
      if (res.statusCode >= 200 &&
          res.statusCode < 300 &&
          decoded is Map &&
          decoded['ok'] != false) {
        final rawUrl = (decoded['url'] ?? '').toString();
        final fullUrl = rawUrl.startsWith('http')
            ? rawUrl
            : rawUrl.startsWith('/')
                ? '$_baseUrl$rawUrl'
                : '$_baseUrl/api/media/file/${decoded['key'] ?? picked.name}';

        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text('تم الرفع بنجاح: $fullUrl'),
              action: SnackBarAction(
                label: 'نسخ الرابط',
                onPressed: () {
                  Clipboard.setData(ClipboardData(text: fullUrl));
                },
              ),
              duration: const Duration(seconds: 6),
            ),
          );
        }
        await _fetchFiles();
      } else {
        final errMsg = decoded is Map
            ? (decoded['error'] ?? decoded['message'] ?? 'فشل الرفع')
            : 'HTTP ${res.statusCode}';
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('خطأ أثناء الرفع: $errMsg')),
          );
        }
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('خطأ أثناء الرفع: $e')),
        );
      }
    } finally {
      if (mounted) {
        setState(() {
          _uploading = false;
          _uploadingCategory = null;
          _uploadProgress = null;
        });
      }
    }
  }

  Future<void> _deleteFile(Map<String, dynamic> file) async {
    final key = _fileKey(file);
    final name = _fileName(file);
    if (key.isEmpty) return;

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: const Text('تأكيد الحذف'),
          content: Text('هل تريد حذف الملف "$name" نهائياً من المستودع السحابي؟'),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('إلغاء'),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(backgroundColor: Colors.red),
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('حذف', style: TextStyle(color: Colors.white)),
            ),
          ],
        ),
      ),
    );

    if (confirmed != true) return;

    try {
      final res = await http.delete(
        Uri.parse('$_baseUrl/api/media/file/$key'),
      );
      if (res.statusCode >= 200 && res.statusCode < 300) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('تم حذف "$name" بنجاح')),
          );
        }
        await _fetchFiles();
      } else {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('فشل الحذف: HTTP ${res.statusCode}')),
          );
        }
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('خطأ أثناء الحذف: $e')),
        );
      }
    }
  }

  Future<void> _openUrl(String url) async {
    final uri = Uri.tryParse(url);
    if (uri == null) return;
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  Widget _buildStatusCard() {
    final bucket = (_statusData?['bucket'] ?? 'halla').toString();
    final region = (_statusData?['region'] ?? 'us-west-4').toString();
    final enabled = _statusData != null &&
        (_statusData!['enabled'] == true ||
            _statusData!['configured'] == true ||
            _statusData!['ok'] == true);

    return Card(
      elevation: 2,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(Icons.cloud_done_rounded, color: Colors.indigo),
                const SizedBox(width: 8),
                const Expanded(
                  child: Text(
                    'حالة المستودع السحابي IDrive e2',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                  ),
                ),
                IconButton(
                  tooltip: 'تحديث',
                  onPressed: _loadingStatus ? null : _refreshAll,
                  icon: _loadingStatus
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.refresh_rounded),
                ),
              ],
            ),
            const SizedBox(height: 10),
            if (_statusError != null)
              Text(
                'تعذر جلب الحالة: $_statusError',
                style: const TextStyle(color: Colors.red),
              )
            else
              Wrap(
                spacing: 12,
                runSpacing: 8,
                children: [
                  Chip(
                    avatar: Icon(
                      enabled ? Icons.check_circle : Icons.error_outline,
                      color: enabled ? Colors.green : Colors.orange,
                      size: 18,
                    ),
                    label: Text(enabled ? 'مفعّل وجاهز' : 'غير مفعّل'),
                  ),
                  Chip(
                    avatar: const Icon(Icons.storage_rounded, size: 18),
                    label: Text('الحاوية: $bucket'),
                  ),
                  Chip(
                    avatar: const Icon(Icons.public_rounded, size: 18),
                    label: Text('المنطقة: $region'),
                  ),
                ],
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildUploadSection() {
    return Card(
      elevation: 2,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'أزرار الرفع السريع حسب الفئة',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 12),
            if (_uploading) ...[
              LinearProgressIndicator(value: _uploadProgress),
              const SizedBox(height: 8),
              Text(
                'جاري رفع الملف إلى فئة ($_uploadingCategory)...',
                style: const TextStyle(fontWeight: FontWeight.w500),
              ),
              const SizedBox(height: 12),
            ],
            Wrap(
              spacing: 10,
              runSpacing: 10,
              children: _kMediaCategories.map((cat) {
                return ElevatedButton.icon(
                  onPressed: _uploading ? null : () => _pickAndUpload(cat),
                  icon: Icon(cat.icon, color: Colors.white),
                  label: Text(
                    cat.title,
                    style: const TextStyle(
                      color: Colors.white,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: cat.color,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 12,
                    ),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(10),
                    ),
                  ),
                );
              }).toList(),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildRepositorySection() {
    final Map<String, int> counts = {
      for (final c in _kMediaCategories) c.id: 0,
    };
    for (final f in _files) {
      final cat = _extractCategory(f);
      counts[cat] = (counts[cat] ?? 0) + 1;
    }

    final query = _searchQuery.trim().toLowerCase();
    final filtered = _files.where((f) {
      final cat = _extractCategory(f);
      if (_selectedCategory != 'all' && cat != _selectedCategory) {
        return false;
      }
      if (query.isNotEmpty) {
        final name = _fileName(f).toLowerCase();
        final key = _fileKey(f).toLowerCase();
        return name.contains(query) || key.contains(query);
      }
      return true;
    }).toList();

    return Card(
      elevation: 2,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Expanded(
                  child: Text(
                    'المستودع السحابي للملفات المرفوعة',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                  ),
                ),
                Text(
                  '${filtered.length} ملف',
                  style: TextStyle(color: Colors.grey.shade600),
                ),
              ],
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _searchController,
              decoration: InputDecoration(
                hintText: 'ابحث باسم الملف أو المسار...',
                prefixIcon: const Icon(Icons.search),
                suffixIcon: _searchQuery.isNotEmpty
                    ? IconButton(
                        icon: const Icon(Icons.clear),
                        onPressed: () {
                          _searchController.clear();
                          setState(() => _searchQuery = '');
                        },
                      )
                    : null,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(10),
                ),
                isDense: true,
              ),
              onChanged: (val) => setState(() => _searchQuery = val),
            ),
            const SizedBox(height: 12),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  Padding(
                    padding: const EdgeInsets.only(left: 8),
                    child: FilterChip(
                      label: Text('الكل (${_files.length})'),
                      selected: _selectedCategory == 'all',
                      onSelected: (_) =>
                          setState(() => _selectedCategory = 'all'),
                    ),
                  ),
                  ..._kMediaCategories.map((cat) {
                    final count = counts[cat.id] ?? 0;
                    return Padding(
                      padding: const EdgeInsets.only(left: 8),
                      child: FilterChip(
                        label: Text('${cat.id} ($count)'),
                        selected: _selectedCategory == cat.id,
                        onSelected: (_) =>
                            setState(() => _selectedCategory = cat.id),
                      ),
                    );
                  }),
                ],
              ),
            ),
            const SizedBox(height: 12),
            if (_loadingList)
              const Center(
                child: Padding(
                  padding: EdgeInsets.all(24),
                  child: CircularProgressIndicator(),
                ),
              )
            else if (_listError != null)
              Text(
                'تعذر جلب الملفات: $_listError',
                style: const TextStyle(color: Colors.red),
              )
            else if (filtered.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 24),
                child: Center(
                  child: Text('لا توجد ملفات مطابقة للبحث أو الفئة المحددة'),
                ),
              )
            else
              ListView.separated(
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                itemCount: filtered.length,
                separatorBuilder: (_, __) => const SizedBox(height: 8),
                itemBuilder: (context, index) {
                  final file = filtered[index];
                  final name = _fileName(file);
                  final key = _fileKey(file);
                  final catId = _extractCategory(file);
                  final catMeta = _kMediaCategories.firstWhere(
                    (c) => c.id == catId,
                    orElse: () => _kMediaCategories.last,
                  );
                  final url = _fileUrl(file);
                  final sizeText = _formatSize(file['size']);

                  return Card(
                    elevation: 0,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(10),
                      side: BorderSide(color: Colors.grey.shade300),
                    ),
                    child: ListTile(
                      contentPadding: const EdgeInsets.all(10),
                      leading: _buildAdaptiveMediaPreview(url, catId, catMeta, name), /* ClipRRect(
                        borderRadius: BorderRadius.circular(8),
                        child: _isImageName(name)
                            ? Image.network(
                                url,
                                width: 52,
                                height: 52,
                                fit: BoxFit.cover,
                                errorBuilder: (_, __, ___) => Container(
                                  width: 52,
                                  height: 52,
                                  color: catMeta.color.withValues(alpha: 0.12),
                                  child: Icon(catMeta.icon, color: catMeta.color),
                                ),
                              )
                            : Container(
                                width: 52,
                                height: 52,
                                color: catMeta.color.withValues(alpha: 0.12),
                                child: Icon(catMeta.icon, color: catMeta.color),
                              ),
                      ), */
                      title: Text(
                        name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      subtitle: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            key,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 12,
                              color: Colors.grey.shade600,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Row(
                            children: [ if (catMeta.fitHint.isNotEmpty) ...[Text(catMeta.fitHint, style: TextStyle(fontSize: 11, color: catMeta.color, fontWeight: FontWeight.w500)), const SizedBox(width: 6)],
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 8,
                                  vertical: 2,
                                ),
                                decoration: BoxDecoration(
                                  color: catMeta.color.withValues(alpha: 0.15),
                                  borderRadius: BorderRadius.circular(6),
                                ),
                                child: Text(
                                  catId,
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: catMeta.color,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Text(
                                sizeText,
                                style: const TextStyle(fontSize: 12),
                              ),
                            ],
                          ),
                        ],
                      ),
                      trailing: Wrap(
                        spacing: 4,
                        children: [
                          IconButton(
                            tooltip: 'نسخ الرابط',
                            icon: const Icon(Icons.copy_rounded),
                            onPressed: () {
                              Clipboard.setData(ClipboardData(text: url));
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(
                                  content: Text('تم نسخ رابط الملف'),
                                ),
                              );
                            },
                          ),
                          IconButton(
                            tooltip: 'فتح',
                            icon: const Icon(Icons.open_in_new_rounded),
                            onPressed: () => _openUrl(url),
                          ),
                          IconButton(
                            tooltip: 'حذف',
                            icon: const Icon(
                              Icons.delete_outline_rounded,
                              color: Colors.red,
                            ),
                            onPressed: () => _deleteFile(file),
                          ),
                        ],
                      ),
                    ),
                  );
                },
              ),
          ],
        ),
      ),
    );
  }
  Widget _buildAdaptiveMediaPreview(String url, String catId, _MediaCategoryMeta catMeta, String name) { final isCircular = catId == 'mic-backgrounds' || catId == 'avatars'; final isContain = catId == 'mic-shapes' || catId == 'badges' || catId == 'gifts'; final isPortrait = catId == 'backgrounds' || catId == 'rooms'; final double w = isPortrait ? 44 : 52; final double h = isPortrait ? 60 : 52; final fallback = Container(width: w, height: h, decoration: BoxDecoration(color: catMeta.color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(10)), child: Icon(catMeta.icon, color: catMeta.color)); if (!_isImageName(name) || url.isEmpty) return fallback; final img = Image.network(url, width: w, height: h, fit: isContain ? BoxFit.contain : BoxFit.cover, alignment: catId == 'avatars' ? Alignment.topCenter : Alignment.center, filterQuality: FilterQuality.high, isAntiAlias: true, gaplessPlayback: true, errorBuilder: (_, __, ___) => fallback); if (isCircular) return ClipOval(child: img); if (isContain) return Container(width: w, height: h, color: Colors.transparent, child: img); return ClipRRect(borderRadius: BorderRadius.circular(8), child: img); }
  
  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: RefreshIndicator(
        onRefresh: _refreshAll,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            _buildStatusCard(),
            const SizedBox(height: 16),
            _buildUploadSection(),
            const SizedBox(height: 16),
            _buildRepositorySection(),
          ],
        ),
      ),
    );
  }
}

