import 'dart:ui';
import '../../core/api/halaa_central_admin_api.dart';
import 'package:material_ui/material_ui.dart';
import '../../models/halaa_models.dart';
import '../../widgets/halaa_popups.dart';
import '../../widgets/welcome_gallery_bg.dart';
import '../../widgets/halaa_animated_logo.dart';

/// Standalone Halaa Admin Login Screen — Responsive for Phone, Tablet & Desktop.
/// Exact match to the approved Admin screenshot:
/// - 6 original rotating admin backgrounds + dark radial scrim
/// - Exact 3D logo `halaa-clear.webp` + `إدارة هلاا`
/// - Dark glass card with empty pill inputs + `إظهار` toggle + teal `دخول الإدارة`
/// - Exact 3 frosted white-mint circular bottom icons: `نسيان الكلمة`, `شروط التطبيق`, `الدعم الفني`
class AdminLoginScreen extends StatefulWidget {
  final HalaaConfig config;
  final HalaaCentralAdminApi api;
  final ValueChanged<String> onAuthenticated;
  final ValueChanged<SupportTicket> onTicketCreated;

  const AdminLoginScreen({
    super.key,
    required this.config,
    required this.api,
    required this.onAuthenticated,
    required this.onTicketCreated,
  });

  @override
  State<AdminLoginScreen> createState() => _AdminLoginScreenState();
}

class _AdminLoginScreenState extends State<AdminLoginScreen> {
  final _userCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  final _mfaCtrl = TextEditingController();
  bool _obscure = true;
  bool _isSubmitting = false;
  String? _error;

  @override
  void dispose() {
    _userCtrl.dispose();
    _passCtrl.dispose();
    _mfaCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_isSubmitting) return;
    final user = _userCtrl.text.trim();
    // Passwords are opaque secrets; trimming changes the credential.
    final password = _passCtrl.text;
    if (user.isEmpty || password.isEmpty) {
      setState(() => _error = 'يرجى إدخال اسم المستخدم وكلمة المرور');
      return;
    }

    setState(() {
      _isSubmitting = true;
      _error = null;
    });
    try {
      await widget.api.login(
        username: user,
        password: password,
        mfaCode: _mfaCtrl.text,
      );
      if (!mounted) return;
      widget.onAuthenticated(user);
    } catch (error) {
      if (!mounted) return;
      final message = error.toString().replaceFirst('Exception: ', '');
      final normalized = message.toUpperCase();
      final userMessage = normalized.contains('ADMIN_AUTH_NOT_CONFIGURED')
          ? 'حساب الإدارة غير مهيأ على الخادم. يلزم ضبط اسم المستخدم وكلمة المرور.'
          : normalized.contains('INVALID ADMINISTRATIVE CREDENTIALS')
              ? 'تعذر التحقق من اسم المستخدم أو كلمة المرور.'
              : message;
      setState(() => _error = userMessage);
    } finally {
      if (mounted) setState(() => _isSubmitting = false);
    }
  }

  Widget _cardCircleOption({
    required String label,
    required IconData icon,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              gradient: const LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [
                  Color.fromRGBO(255, 255, 255, 0.85),
                  Color.fromRGBO(213, 243, 247, 0.65),
                ],
              ),
              border: Border.all(
                color: const Color.fromRGBO(255, 255, 255, 0.72),
              ),
            ),
            child: Icon(icon, color: const Color(0xFF143A42), size: 22),
          ),
          const SizedBox(height: 6),
          Text(
            label,
            style: const TextStyle(
              color: Colors.white,
              fontSize: 12,
              fontWeight: FontWeight.w700,
              shadows: [Shadow(color: Color(0x73000000), blurRadius: 3)],
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: WelcomeGalleryBackground(
        images: widget.config.bgImages,
        rotationSeconds: widget.config.rotationSeconds,
        darkAdminScrim: true,
        child: SafeArea(
          child: LayoutBuilder(
            builder: (context, constraints) {
              final w = constraints.maxWidth;

              final cardMaxW = w >= 1024 ? 410.0 : (w >= 600 ? 380.0 : 346.0);
              final logoH = (MediaQuery.of(context).size.width * 0.64).clamp(210.0, 285.0);

              return Center(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 18,
                    vertical: 10,
                  ),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      HalaaAnimatedLogo(height: logoH),
                      const SizedBox(height: 4),
                      const Text(
                        'إدارة هلاا',
                        style: TextStyle(
                          fontSize: 22,
                          fontWeight: FontWeight.w800,
                          color: Color(0xFFF3FBFC),
                          shadows: [
                            Shadow(
                              color: Color.fromRGBO(0, 0, 0, 0.55),
                              blurRadius: 12,
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 12),
                      ConstrainedBox(
                        constraints: BoxConstraints(maxWidth: cardMaxW),
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(28),
                          child: BackdropFilter(
                            filter: ImageFilter.blur(sigmaX: 16, sigmaY: 16),
                            child: Container(
                              padding: const EdgeInsets.fromLTRB(20, 22, 20, 18),
                              decoration: BoxDecoration(
                                color: const Color.fromRGBO(10, 30, 38, 0.52),
                                borderRadius: BorderRadius.circular(28),
                                border: Border.all(
                                  color:
                                      const Color.fromRGBO(255, 255, 255, 0.30),
                                ),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  const Text(
                                    'اسم المستخدم',
                                    style: TextStyle(
                                      fontSize: 13,
                                      fontWeight: FontWeight.w700,
                                      color: Color(0xFFD6F4F7),
                                    ),
                                  ),
                                  const SizedBox(height: 6),
                                  TextField(
                                    controller: _userCtrl,
                                    textInputAction: TextInputAction.next,
                                    style: const TextStyle(
                                      color: Colors.white,
                                      fontSize: 15,
                                    ),
                                    decoration: InputDecoration(
                                      filled: true,
                                      hintText: 'اسم حساب المشرف المعتمد',
                                      hintStyle: const TextStyle(color: Color(0xFFB7D1D5)),
                                      fillColor: const Color.fromRGBO(
                                          255, 255, 255, 0.14),
                                      contentPadding:
                                          const EdgeInsets.symmetric(
                                        horizontal: 16,
                                        vertical: 11,
                                      ),
                                      enabledBorder: OutlineInputBorder(
                                        borderRadius:
                                            BorderRadius.circular(999),
                                        borderSide: const BorderSide(
                                          color: Color.fromRGBO(
                                              255, 255, 255, 0.30),
                                        ),
                                      ),
                                      focusedBorder: OutlineInputBorder(
                                        borderRadius:
                                            BorderRadius.circular(999),
                                        borderSide: const BorderSide(
                                          color: Color(0xFF5EEAD4),
                                        ),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(height: 13),
                                  const Text(
                                    'كلمة المرور',
                                    style: TextStyle(
                                      fontSize: 13,
                                      fontWeight: FontWeight.w700,
                                      color: Color(0xFFD6F4F7),
                                    ),
                                  ),
                                  const SizedBox(height: 6),
                                  TextField(
                                    controller: _passCtrl,
                                    obscureText: _obscure,
                                    onSubmitted: (_) => _submit(),
                                    style: const TextStyle(
                                      color: Colors.white,
                                      fontSize: 15,
                                    ),
                                    decoration: InputDecoration(
                                      filled: true,
                                      fillColor: const Color.fromRGBO(
                                          255, 255, 255, 0.14),
                                      contentPadding:
                                          const EdgeInsets.symmetric(
                                        horizontal: 16,
                                        vertical: 11,
                                      ),
                                      suffixIcon: TextButton(
                                        onPressed: () => setState(
                                            () => _obscure = !_obscure),
                                        child: Text(
                                          _obscure ? 'إظهار' : 'إخفاء',
                                          style: const TextStyle(
                                            fontSize: 12.5,
                                            color: Color(0xFFBFEEF3),
                                          ),
                                        ),
                                      ),
                                      enabledBorder: OutlineInputBorder(
                                        borderRadius:
                                            BorderRadius.circular(999),
                                        borderSide: const BorderSide(
                                          color: Color.fromRGBO(
                                              255, 255, 255, 0.30),
                                        ),
                                      ),
                                      focusedBorder: OutlineInputBorder(
                                        borderRadius:
                                            BorderRadius.circular(999),
                                        borderSide: const BorderSide(
                                          color: Color(0xFF5EEAD4),
                                        ),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(height: 13),
                                  const Text('رمز MFA (إن كان مفعّلاً)', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: Color(0xFFD6F4F7))),
                                  const SizedBox(height: 6),
                                  TextField(
                                    controller: _mfaCtrl,
                                    keyboardType: TextInputType.number,
                                    autofillHints: const [AutofillHints.oneTimeCode],
                                    onSubmitted: (_) => _submit(),
                                    style: const TextStyle(color: Colors.white, fontSize: 15),
                                    decoration: InputDecoration(
                                      filled: true,
                                      hintText: 'رمز من 6 أرقام أو رمز استرداد',
                                      hintStyle: const TextStyle(color: Color(0xFFB7D1D5)),
                                      fillColor: const Color.fromRGBO(255, 255, 255, 0.14),
                                      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 11),
                                      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(999), borderSide: const BorderSide(color: Color.fromRGBO(255, 255, 255, 0.30))),
                                      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(999), borderSide: const BorderSide(color: Color(0xFF5EEAD4))),
                                    ),
                                  ),
                                  const SizedBox(height: 14),
                                  InkWell(
                                    onTap: _isSubmitting ? null : _submit,
                                    borderRadius: BorderRadius.circular(999),
                                    child: Container(
                                      height: 44,
                                      alignment: Alignment.center,
                                      decoration: BoxDecoration(
                                        gradient: const LinearGradient(
                                          colors: [
                                            Color(0xFF14B8A6),
                                            Color(0xFF0F7682),
                                          ],
                                        ),
                                        borderRadius:
                                            BorderRadius.circular(999),
                                      ),
                                      child: Text(
                                        _isSubmitting ? 'جارٍ التحقق...' : 'دخول الإدارة',
                                        style: const TextStyle(
                                          color: Colors.white,
                                          fontSize: 16,
                                          fontWeight: FontWeight.w800,
                                        ),
                                      ),
                                    ),
                                  ),
                                  if (_error != null) ...[
                                    const SizedBox(height: 8),
                                    Text(
                                      _error!,
                                      textAlign: TextAlign.center,
                                      style: const TextStyle(
                                        fontSize: 12.5,
                                        fontWeight: FontWeight.w700,
                                        color: Color(0xFFFCA5A5),
                                      ),
                                    ),
                                  ],
                                  const SizedBox(height: 14),
                                  const Divider(
                                    color: Color.fromRGBO(255, 255, 255, 0.22),
                                  ),
                                  const SizedBox(height: 10),
                                  Row(
                                    mainAxisAlignment: MainAxisAlignment.center,
                                    children: [
                                      _cardCircleOption(
                                        label: 'نسيان الكلمة',
                                        icon: Icons.vpn_key_outlined,
                                        onTap: () => showResetPasswordPopup(
                                          context,
                                          darkMode: true,
                                        ),
                                      ),
                                      const SizedBox(width: 24),
                                      _cardCircleOption(
                                        label: 'شروط التطبيق',
                                        icon: Icons.description_outlined,
                                        onTap: () => showServiceTermsPopup(
                                          context,
                                          darkMode: true,
                                        ),
                                      ),
                                      const SizedBox(width: 24),
                                      _cardCircleOption(
                                        label: 'الدعم الفني',
                                        icon: Icons.support_agent_rounded,
                                        onTap: () => showSupportPopup(
                                          context: context,
                                          existingTickets: widget.config.tickets,
                                          onTicketCreated:
                                              widget.onTicketCreated,
                                          darkMode: true,
                                        ),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
      ),
    );
  }
}
