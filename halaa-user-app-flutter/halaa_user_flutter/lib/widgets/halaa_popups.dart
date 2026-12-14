import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:ui';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import '../services/auth_i18n.dart';
import '../services/halaa_storage.dart';
import '../models/halaa_models.dart';
import '../services/supabase_auth_service.dart';
import 'package:supabase_flutter/supabase_flutter.dart'
    show AuthException, OtpType, UserAttributes;

/// Translucent frosted-glass dialog that automatically adapts to the active page theme.
Future<T?> showHalaaGlassDialog<T>({
  required BuildContext context,
  required String title,
  required Widget child,
  bool darkMode = false,
  bool fullScreen = false,
}) {
  final scheme = Theme.of(context).colorScheme;
  final viewport = MediaQuery.sizeOf(context);
  final useFullScreen = fullScreen || viewport.width < 480;
  final surface = darkMode ? const Color(0xFF0B202B) : scheme.surface;
  final glassStart = Color.lerp(surface, scheme.primary, 0.32)!.withValues(alpha: 0.34);
  final glassMid = Color.lerp(surface, scheme.secondary, 0.24)!.withValues(alpha: 0.27);
  final glassEnd = surface.withValues(alpha: 0.24);
  final barrierCol = Color.lerp(scheme.surface, scheme.primary, 0.18)!.withValues(alpha: 0.30);
  final borderCol = scheme.primary.withValues(alpha: 0.62);

  return showDialog<T>(
    context: context,
    barrierColor: barrierCol,
    builder: (ctx) {
      final radius = useFullScreen ? 0.0 : 24.0;
      final panel = ClipRRect(
        borderRadius: BorderRadius.circular(radius),
        child: BackdropFilter(
          filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
          child: Container(
            padding: EdgeInsets.fromLTRB(20, useFullScreen ? 24 : 18, 20, 18),
            decoration: BoxDecoration(
              gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [glassStart, glassMid, glassEnd]),
              borderRadius: BorderRadius.circular(radius),
              border: Border.all(color: borderCol, width: 1.2),
              boxShadow: const [BoxShadow(color: Color.fromRGBO(0, 0, 0, 0.32), blurRadius: 24, offset: Offset(0, 10))],
            ),
            child: Stack(
              children: [
                _HalaaRightScrollBody(
                  primary: scheme.primary,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Padding(
                        padding: const EdgeInsets.only(left: 40),
                        child: Text(title, style: const TextStyle(fontSize: 18.5, fontWeight: FontWeight.w800, color: Colors.white)),
                      ),
                      const SizedBox(height: 14),
                      child,
                    ],
                  ),
                ),
                Positioned(
                  top: 0,
                  left: 0,
                  child: InkWell(
                    onTap: () => Navigator.of(ctx).pop(),
                    customBorder: const CircleBorder(),
                    child: Container(
                      width: 32,
                      height: 32,
                      decoration: BoxDecoration(shape: BoxShape.circle, color: const Color.fromRGBO(255, 255, 255, 0.18), border: Border.all(color: const Color.fromRGBO(255, 255, 255, 0.45))),
                      child: const Center(child: Text('×', style: TextStyle(fontSize: 20, height: 1, fontWeight: FontWeight.w700, color: Colors.white))),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      );

      if (useFullScreen) {
        return Dialog.fullscreen(
          backgroundColor: Colors.transparent,
          child: SafeArea(child: SizedBox.expand(child: panel)),
        );
      }
      return Dialog(
        backgroundColor: Colors.transparent,
        elevation: 0,
        insetPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 24),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 380, maxHeight: 620),
          child: panel,
        ),
      );
    },
  );
}

InputDecoration _glassFieldDeco(String label, Color primary) => InputDecoration(
      labelText: label,
      labelStyle: const TextStyle(
        color: Color(0xFFE0F2FE),
        fontWeight: FontWeight.w600,
      ),
      filled: true,
      fillColor: const Color.fromRGBO(255, 255, 255, 0.14),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: Color.fromRGBO(255, 255, 255, 0.30)),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: BorderSide(color: primary, width: 1.5),
      ),
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
    );

/// 1. Email Access Popup (#email-access) — Login & Signup modes
Future<void> showEmailAccessPopup({
  required BuildContext context,
  required bool isSignup,
  required SupabaseAuthService authService, 
  void Function(String user)? onLoggedIn,
}) {
  final nickCtrl = TextEditingController();
  final emailCtrl = TextEditingController();
  final passCtrl = TextEditingController();
  final confirmCtrl = TextEditingController();
  String gender = '';
  String country = 'السعودية';
  String? errorMsg;
  bool busy = false; bool obscurePass = true; bool obscureConfirm = true; bool rememberMe = false;
  bool adminLogin = false;

  const countries = [
    'السعودية',
    'الإمارات العربية المتحدة',
    'الكويت',
    'قطر',
    'البحرين',
    'عمان',
    'مصر',
    'الأردن',
    'العراق',
    'المغرب',
    'الجزائر',
    'تونس',
    'لبنان',
    'اليمن',
    'السودان',
    'تركيا',
  ];

  final primary = Theme.of(context).colorScheme.primary;
  return showHalaaGlassDialog<void>(
    context: context,
    title: isSignup ? 'إنشاء حساب جديد' : 'تسجيل الدخول',
    child: StatefulBuilder(
      builder: (ctx, setState) {
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (isSignup) ...[
              TextField(
                controller: nickCtrl,
                style: const TextStyle(color: Colors.white),
                decoration: _glassFieldDeco('اسم المستخدم', primary),
              ),
              const SizedBox(height: 10),
            ],
            TextField(
              controller: emailCtrl,
              keyboardType: isSignup ? TextInputType.emailAddress : TextInputType.text,
              textDirection: TextDirection.ltr,
              style: const TextStyle(color: Colors.white),
              decoration: _glassFieldDeco(
                isSignup ? 'البريد الإلكتروني' : adminLogin ? 'اسم مستخدم الإدارة' : 'البريد الإلكتروني أو اسم المستخدم',
                primary,
              ),
            ),
            const SizedBox(height: 10),
            if (isSignup) ...[
              DropdownButtonFormField<String>(
                initialValue: gender.isEmpty ? null : gender,
                dropdownColor: const Color(0xFF0A242E),
                style: const TextStyle(color: Colors.white),
                decoration: _glassFieldDeco('الجنس', primary),
                items: const [
                  DropdownMenuItem(value: 'ذكر', child: Text('ذكر')),
                  DropdownMenuItem(value: 'أنثى', child: Text('أنثى')),
                  DropdownMenuItem(
                    value: 'أفضل عدم الإفصاح',
                    child: Text('أفضل عدم الإفصاح'),
                  ),
                ],
                onChanged: (v) => setState(() => gender = v ?? ''),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                initialValue: country,
                dropdownColor: const Color(0xFF0A242E),
                style: const TextStyle(color: Colors.white),
                decoration: _glassFieldDeco('الدولة', primary),
                items: countries
                    .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                    .toList(),
                onChanged: (v) {
                  if (v != null) setState(() => country = v);
                },
              ),
              const SizedBox(height: 10),
            ],
            TextField(
              controller: passCtrl,
              obscureText: obscurePass,
              style: const TextStyle(color: Colors.white),
              decoration: _glassFieldDeco('كلمة المرور', primary).copyWith(suffixIcon: IconButton(icon: Icon(obscurePass ? Icons.visibility_off : Icons.visibility, color: Colors.white70, size: 20), onPressed: () => setState(() => obscurePass = !obscurePass))),
            ),
            if (isSignup) ...[
              const SizedBox(height: 10),
              TextField(
                controller: confirmCtrl,
                obscureText: obscureConfirm,
                style: const TextStyle(color: Colors.white),
                decoration: _glassFieldDeco('تأكيد كلمة المرور', primary).copyWith(suffixIcon: IconButton(icon: Icon(obscureConfirm ? Icons.visibility_off : Icons.visibility, color: Colors.white70, size: 20), onPressed: () => setState(() => obscureConfirm = !obscureConfirm))),
              ),
            ],
          if (!isSignup && !adminLogin) ...[
            const SizedBox(height: 8),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                InkWell(
                  onTap: busy ? null : () => setState(() => rememberMe = !rememberMe),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Checkbox(
                        value: rememberMe,
                        onChanged: busy ? null : (v) => setState(() => rememberMe = v ?? false),
                      ),
                      const Text('تذكر تسجيل الدخول', style: TextStyle(color: Colors.white70, fontSize: 13)),
                    ],
                  ),
                ),
                TextButton(
                onPressed: busy
                    ? null
                    : () async {
                        Navigator.of(ctx).pop();
                        await Future<void>.delayed(Duration.zero);
                        if (context.mounted) {
                          await _showPasswordRecoveryDialog(
                            context,
                            authService,
                            title: 'استعادة الحساب',
                            useGlassFields: true,
                          );
                        }
                      },
                  child: const Text('نسيت كلمة المرور؟', style: TextStyle(fontSize: 13)),
                ),
              ],
            ),
          ],
          if (!isSignup) ...[
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: TextButton.icon(
                onPressed: busy ? null : () => setState(() {
                  adminLogin = !adminLogin;
                  errorMsg = null;
                }),
                icon: Icon(adminLogin ? Icons.person_outline_rounded : Icons.admin_panel_settings_outlined, size: 17),
                label: Text(adminLogin ? 'العودة إلى دخول المستخدم' : 'الدخول كمدير الغرف'),
              ),
            ),
          ],
            if (errorMsg != null) ...[
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(
                  color: const Color.fromRGBO(220, 38, 38, 0.25),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: const Color(0xFFDC2626)),
                ),
                child: Text(
                  errorMsg!,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    color: Color(0xFFFCA5A5),
                    fontWeight: FontWeight.w800,
                    fontSize: 13,
                  ),
                ),
              ),
            ],
            const SizedBox(height: 14),
            ElevatedButton(
              onPressed: busy ? null : () async {
                final email = emailCtrl.text.trim();
                final pass = passCtrl.text;
                final nick = nickCtrl.text.trim();
                if (isSignup && nick.isEmpty) {
                  setState(() => errorMsg = 'اسم المستخدم غير صحيح');
                  return;
                }
                if (email.isEmpty || (isSignup && !email.contains('@'))) {
                  setState(
                    () => errorMsg = 'البريد الإلكتروني أو اسم المستخدم غير صحيح',
                  );
                  return;
                }
                if (pass.isEmpty || (isSignup && pass.length < 6)) {
                  setState(() => errorMsg = 'كلمة المرور غير صحيحة');
                  return;
                }
                if (isSignup && pass != confirmCtrl.text) {
                  setState(() => errorMsg = 'تأكيد كلمة المرور غير مطابق');
                  return;
                }
                setState(() { busy = true; errorMsg = null; });
                try {
                  if (isSignup) {
                    final result = await authService.auth.signUp(email: email, password: pass,
                      emailRedirectTo: authService.redirect,
                      data: {'nickname': nick, 'gender': gender, 'country': country});
                    if (result.session != null) { await authService.syncCurrentUserToServer(); final u = authService.displayName ?? nick; if (ctx.mounted) Navigator.of(ctx).pop(); onLoggedIn?.call(u); return; } if (context.mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('تحقّق من بريدك لتأكيد الحساب ثم سجّل الدخول.')));
                    }
                  } else if (adminLogin) {
                    final cfg = await HalaaStorage().loadConfig();
                    final adminName = await authService.signInAsAdminRoom(
                      username: email,
                      password: pass,
                      serverUrl: cfg.serverEndpoint,
                    );
                    if (ctx.mounted) Navigator.of(ctx).pop();
                    onLoggedIn?.call(adminName);
                    return;
                  } else {
                    final kind = AuthI18n.detectIdentifierType(email);
                    if (kind == 'email') {
                      await authService.auth.signInWithPassword(email: email, password: pass);
                    } else if (kind == 'phone') {
                      await authService.auth.signInWithPassword(phone: email, password: pass);
                    } else {
                      final cfg = await HalaaStorage().loadConfig();
                      final response = await http.post(
                        Uri.parse('${cfg.serverEndpoint}/api/auth/unified-login'),
                        headers: {'Content-Type': 'application/json'},
                        body: jsonEncode({'identifier': email, 'password': pass, 'rememberMe': rememberMe}),
                      ).timeout(const Duration(seconds: 15));
                      if (response.statusCode != 200) {
                        if (ctx.mounted) setState(() => errorMsg = AuthI18n.tr(response.statusCode == 429 ? 'too_many_attempts' : 'invalid_credentials'));
                        return;
                      }
                      final result = jsonDecode(response.body);
                      final refresh = result is Map ? result['supabaseRefreshToken'] : null;
                      if (refresh is! String || refresh.isEmpty) {
                        if (ctx.mounted) setState(() => errorMsg = 'استخدم البريد أو الهاتف الموثّق لإكمال الدخول إلى حسابك');
                        return;
                      }
                      await authService.auth.setSession(refresh);
                    }
                    if (authService.currentSession == null) throw StateError('تعذّر استعادة الجلسة');
                    await authService.syncCurrentUserToServer();
                    if (ctx.mounted) Navigator.of(ctx).pop();
                    onLoggedIn?.call(authService.displayName ?? email);
                    return;
                  }
                  if (ctx.mounted) Navigator.of(ctx).pop();
                } on AuthException catch (e) {
                  if (ctx.mounted) { setState(() => errorMsg = isSignup && e.code == 'email_not_confirmed'
                      ? 'أكّد بريدك الإلكتروني أولاً.' : isSignup ? 'تعذّر إنشاء الحساب. راجع البريد وقوة كلمة المرور.' : AuthI18n.tr('invalid_credentials')); }
                } on SocketException catch (_) { if (ctx.mounted) setState(() => errorMsg = AuthI18n.tr('check_internet')); } on TimeoutException catch (_) { if (ctx.mounted) setState(() => errorMsg = AuthI18n.tr('server_unreachable')); } catch (error) {
                  final raw = error.toString();
                  final message = adminLogin
                      ? raw.contains('ADMIN_AUTH_NOT_CONFIGURED')
                          ? 'بيانات دخول الإدارة غير مهيأة على الخادم.'
                          : raw.contains('UNAUTHORIZED')
                              ? 'تعذر التحقق من اسم مستخدم الإدارة أو كلمة المرور.'
                              : raw.contains('عنوان خادم الإدارة')
                                  ? 'عنوان خادم الإدارة غير صالح.'
                                  : 'تعذر تسجيل الدخول إلى الإدارة. تحقق من الاتصال ثم أعد المحاولة.'
                      : AuthI18n.tr('generic_error');
                  if (ctx.mounted) setState(() => errorMsg = message);
                } finally {
                  if (ctx.mounted) setState(() => busy = false);
                }
              },
              style: ElevatedButton.styleFrom(
                backgroundColor: isSignup
                    ? const Color(0xFFB5530B)
                    : primary,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(vertical: 12),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                ),
              ),
              child: Text(
                busy ? 'جارٍ التحقق…' : isSignup ? 'إنشاء الحساب' : adminLogin ? 'دخول كمدير' : 'تسجيل الدخول',
                style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
              ),
            ),
          ],
        );
      },
    ),
  );
}
/// 2. Reset Password Popup (#reset-options)
Future<void> showResetPasswordPopup(
  BuildContext context, {
  required SupabaseAuthService authService,
}) => _showPasswordRecoveryDialog(
  context,
  authService,
  title: 'استعادة كلمة المرور',
  useGlassFields: false,
);

Future<void> _showPasswordRecoveryDialog(
  BuildContext context,
  SupabaseAuthService authService, {
  required String title,
  required bool useGlassFields,
}) async {
  final identifierCtrl = TextEditingController();
  final codeCtrl = TextEditingController();
  final passwordCtrl = TextEditingController();
  final primary = Theme.of(context).colorScheme.primary;
  String? feedback;
  bool busy = false;
  bool phoneOtpSent = false;
  bool feedbackIsError = false;

  InputDecoration fieldDecoration(String label) => useGlassFields
      ? _glassFieldDeco(label, primary)
      : InputDecoration(labelText: label, border: const OutlineInputBorder());

  try {
    await showHalaaGlassDialog<void>(
      context: context,
      title: title,
      child: StatefulBuilder(
        builder: (ctx, update) => Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: identifierCtrl,
              enabled: !phoneOtpSent && !busy,
              keyboardType: TextInputType.text,
              textDirection: TextDirection.ltr,
              style: useGlassFields ? const TextStyle(color: Colors.white) : null,
              decoration: fieldDecoration('البريد الإلكتروني أو رقم الهاتف الموثّق'),
            ),
            if (phoneOtpSent) ...[
              const SizedBox(height: 10),
              TextField(
                controller: codeCtrl,
                enabled: !busy,
                keyboardType: TextInputType.number,
                autofillHints: const [AutofillHints.oneTimeCode],
                textDirection: TextDirection.ltr,
                style: useGlassFields ? const TextStyle(color: Colors.white) : null,
                decoration: fieldDecoration('رمز التحقق'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: passwordCtrl,
                enabled: !busy,
                obscureText: true,
                textDirection: TextDirection.ltr,
                style: useGlassFields ? const TextStyle(color: Colors.white) : null,
                decoration: fieldDecoration('كلمة المرور الجديدة'),
              ),
            ],
            if (feedback != null) ...[
              const SizedBox(height: 10),
              Text(
                feedback!,
                style: TextStyle(
                  color: feedbackIsError ? Colors.redAccent : Colors.greenAccent,
                  fontSize: 13,
                ),
              ),
            ],
            const SizedBox(height: 14),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: busy
                    ? null
                    : () async {
                        final identifier = identifierCtrl.text.trim();
                        final type = AuthI18n.detectIdentifierType(identifier);
                        if (type != 'email' && type != 'phone') {
                          update(() {
                            feedback = 'أدخل بريداً إلكترونياً أو رقم هاتف موثّقاً.';
                            feedbackIsError = true;
                          });
                          return;
                        }
                        if (type == 'phone' &&
                            phoneOtpSent &&
                            (codeCtrl.text.trim().isEmpty || passwordCtrl.text.length < 6)) {
                          update(() {
                            feedback = 'أدخل رمز التحقق وكلمة مرور من 6 أحرف على الأقل.';
                            feedbackIsError = true;
                          });
                          return;
                        }

                        update(() {
                          busy = true;
                          feedback = null;
                          feedbackIsError = false;
                        });
                        try {
                          if (type == 'email') {
                            await authService.auth.resetPasswordForEmail(
                              identifier,
                              redirectTo: authService.redirect,
                            );
                            if (ctx.mounted) Navigator.of(ctx).pop();
                            if (context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(
                                  content: Text('إذا كان البريد مسجلاً، ستصلك رسالة استعادة.'),
                                ),
                              );
                            }
                          } else if (!phoneOtpSent) {
                            await authService.auth.signInWithOtp(
                              phone: identifier,
                              shouldCreateUser: false,
                            );
                            if (ctx.mounted) {
                              update(() {
                                phoneOtpSent = true;
                                feedback = 'أرسلنا رمز تحقق إلى رقم الهاتف الموثّق.';
                                feedbackIsError = false;
                              });
                            }
                          } else {
                            await authService.auth.verifyOTP(
                              type: OtpType.sms,
                              token: codeCtrl.text.trim(),
                              phone: identifier,
                            );
                            await authService.auth.updateUser(
                              UserAttributes(password: passwordCtrl.text),
                            );
                            try {
                              await authService.syncCurrentUserToServer();
                            } catch (_) {
                              // Password recovery has succeeded; profile sync can retry later.
                            }
                            if (ctx.mounted) Navigator.of(ctx).pop();
                            if (context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(
                                  content: Text('تم تغيير كلمة المرور بنجاح.'),
                                ),
                              );
                            }
                          }
                        } on AuthException catch (_) {
                          if (ctx.mounted) {
                            update(() {
                              feedback = phoneOtpSent
                                  ? 'تعذر التحقق من الرمز أو تغيير كلمة المرور.'
                                  : 'تعذر إرسال الطلب. تحقق من بيانات الحساب وإعدادات الاستعادة.';
                              feedbackIsError = true;
                            });
                          }
                        } catch (_) {
                          if (ctx.mounted) {
                            update(() {
                              feedback = phoneOtpSent
                                  ? 'تعذر التحقق من الرمز أو تغيير كلمة المرور.'
                                  : 'تعذر إرسال الطلب. حاول مجدداً.';
                              feedbackIsError = true;
                            });
                          }
                        } finally {
                          if (ctx.mounted) update(() => busy = false);
                        }
                      },
                child: Text(
                  busy
                      ? 'جارٍ الإرسال…'
                      : phoneOtpSent
                          ? 'تأكيد الرمز وتغيير كلمة المرور'
                          : 'إرسال رابط الاستعادة أو رمز الهاتف',
                ),
              ),
            ),
          ],
        ),
      ),
    );
  } finally {
    identifierCtrl.dispose();
    codeCtrl.dispose();
    passwordCtrl.dispose();
  }
}

/// 3. Service Terms Popup (#service-terms) — Verbatim 7 sections
Future<void> showServiceTermsPopup(
  BuildContext context, {
  bool darkMode = false,
}) {
  const sections = [
    (
      'الحساب وأمانه',
      'استخدم حسابك الشخصي واسمًا يميزك. احتفظ بكلمة المرور ورموز التحقق لنفسك. إذا وصلك طلب لهذه البيانات من شخص يدّعي أنه مشرف، فلا تشاركها معه.',
    ),
    (
      'المشاركة في الغرف الصوتية',
      'استأذن قبل فتح الميكروفون في الغرف التي تنظّم أدوار المتحدثين. أعطِ الآخرين فرصة للكلام، وتجنّب الضوضاء المتعمّدة أو العودة إلى الميكروفون بعد أن يطلب منك المشرف التوقف.',
    ),
    (
      'الاحترام والخصوصية',
      'يُحظر التنمّر والتهديد والتحرش وانتحال الهوية. لا تسجّل صوت مشارك أو تنشر صورته أو رسائله أو رقم هاتفه من دون إذنه، حتى لو كانت الغرفة عامة.',
    ),
    (
      'اللعب العادل',
      'التزم بقواعد اللعبة ودورك في المباراة. لا تستخدم برامج غش أو تستغل خللًا لتغيير النتيجة أو الرصيد. إذا لاحظت خطأ، اذكر اسم اللعبة وما حدث عند الإبلاغ عنه.',
    ),
    (
      'العملات والهدايا',
      'راجع اسم المستلم والهدية وعدد العملات قبل تأكيد الإرسال. عند الشراء، تحقّق من السعر والحساب المستخدم واحتفظ بالإيصال. تجنّب الروابط التي تطلب بيانات دخولك مقابل شحن مجاني.',
    ),
    (
      'المحتوى والروابط',
      'شارك ما تملكه أو لديك إذن بنشره. يُحظر إرسال روابط احتيالية أو ملفات ضارة أو إعلانات متكررة تعطل المحادثة.',
    ),
    (
      'الإبلاغ عن إساءة',
      'عند حدوث إساءة، يمكنك مغادرة الغرفة وإبلاغ مشرفها. اذكر اسم الغرفة ووقت الواقعة ووصفًا مختصرًا لما حدث، وتجنّب تضمين معلومات شخصية لا علاقة لها بالبلاغ.',
    ),
  ];

  return showHalaaGlassDialog<void>(
    context: context,
    darkMode: darkMode,
    title: 'شروط الخدمة',
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: sections
          .map(
            (s) => Container(
              padding: const EdgeInsets.symmetric(vertical: 10),
              decoration: const BoxDecoration(
                border: Border(
                  bottom: BorderSide(color: Color.fromRGBO(255, 255, 255, 0.16)),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    s.$1,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w800,
                      color: Color(0xFF99F6E4),
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    s.$2,
                    style: const TextStyle(
                      fontSize: 13.5,
                      height: 1.65,
                      color: Colors.white,
                    ),
                  ),
                ],
              ),
            ),
          )
          .toList(),
    ),
  );
}

/// 4. Support Tickets Popup (#help) — New Ticket + Track Ticket
Future<void> showSupportPopup({
  required BuildContext context,
  required List<SupportTicket> existingTickets,
  required ValueChanged<SupportTicket> onTicketCreated,
  bool darkMode = false,
}) {
  int activeTab = 0;
  String reason = '';
  final contactCtrl = TextEditingController();
  final detailsCtrl = TextEditingController();
  final trackCtrl = TextEditingController();
  String? formError;
  String? createdId;
  SupportTicket? foundTicket;
  bool searched = false;

  const reasons = [
    'حظر IP',
    'الحساب لا يعمل',
    'مشكلة في الدخول',
    'نسيان كلمة المرور',
    'نسيان البيانات',
    'شيء آخر',
  ];

  final primary = Theme.of(context).colorScheme.primary;
  return showHalaaGlassDialog<void>(
    context: context,
    darkMode: darkMode,
    title: 'الدعم الفني',
    child: StatefulBuilder(
      builder: (ctx, setState) {
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: ChoiceChip(
                    label: const Center(child: Text('تذكرة جديدة')),
                    selected: activeTab == 0,
                    onSelected: (_) => setState(() => activeTab = 0),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: ChoiceChip(
                    label: const Center(child: Text('متابعة تذكرة')),
                    selected: activeTab == 1,
                    onSelected: (_) => setState(() => activeTab = 1),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            if (activeTab == 0) ...[
              if (createdId != null) ...[
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color.fromRGBO(16, 185, 129, 0.22),
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: const Color(0xFF34D399)),
                  ),
                  child: Column(
                    children: [
                      const Text(
                        'تم استلام تذكرتك بنجاح! احتفظ برقم التذكرة للمتابعة:',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          color: Colors.white,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 6),
                      SelectableText(
                        createdId!,
                        style: const TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.w900,
                          color: Color(0xFF99F6E4),
                        ),
                      ),
                      const SizedBox(height: 8),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          OutlinedButton(
                            onPressed: () {
                              Clipboard.setData(ClipboardData(text: createdId!));
                            },
                            child: const Text('نسخ الرقم'),
                          ),
                          const SizedBox(width: 8),
                          ElevatedButton(
                            onPressed: () {
                              trackCtrl.text = createdId!;
                              setState(() => activeTab = 1);
                            },
                            child: const Text('متابعة التذكرة'),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ] else ...[ _SupportGuideBox(primary: primary, title: 'شروحات وإرشادات توضيحية', body: '1) اختر نوع المشكلة المناسب. 2) أدخل بريداً إلكترونياً أو رقم هاتف صحيحاً للرد. 3) وضّح تفاصيل المشكلة ووقتها أو رقم الغرفة/المعاملة. 4) احتفظ برقم التذكرة HLA- لمتابعتها لاحقاً.'), const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: reason.isEmpty ? null : reason,
                  dropdownColor: Color.lerp(Theme.of(context).colorScheme.surface, primary, 0.25)!.withValues(alpha: 0.94),
                  style: const TextStyle(color: Colors.white),
                  decoration: _glassFieldDeco('اختر سبب المشكلة...', primary),
                  items: reasons
                      .map((r) => DropdownMenuItem(value: r, child: Text(r)))
                      .toList(),
                  onChanged: (v) => setState(() => reason = v ?? ''),
                ), const SizedBox(height: 8), _SupportGuideBox(primary: primary, title: 'ملاحظة حسب نوع المشكلة', body: _supportReasonHint(reason, reasons)),
                const SizedBox(height: 8),
                TextField(
                  controller: contactCtrl,
                  style: const TextStyle(color: Colors.white),
                  decoration: _glassFieldDeco(
                    'اسم المستخدم أو البريد أو رقم الجوال',
                    primary,
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: detailsCtrl,
                  maxLines: 3,
                  style: const TextStyle(color: Colors.white),
                  decoration: _glassFieldDeco('تفاصيل المشكلة', primary),
                ),
                if (formError != null) ...[
                  const SizedBox(height: 8),
                  Text(
                    formError!,
                    style: const TextStyle(
                      color: Color(0xFFFCA5A5),
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ],
                const SizedBox(height: 10),
                ElevatedButton(
                  onPressed: () {
                    if (reason.isEmpty) {
                      setState(() => formError = 'يرجى اختيار سبب المشكلة');
                      return;
                    }
                    final id = 'HLA-${100000 + Random().nextInt(899999)}';
                    final t = SupportTicket(
                      id: id,
                      reason: reason,
                      contact: contactCtrl.text.trim(),
                      details: detailsCtrl.text.trim(),
                      createdAt: DateTime.now().toIso8601String(),
                    );
                    onTicketCreated(t);
                    setState(() {
                      formError = null;
                      createdId = id;
                    });
                  },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: primary,
                    foregroundColor: Colors.white,
                  ),
                  child: const Text('إرسال التذكرة'),
                ),
              ],
            ] else ...[ _SupportGuideBox(primary: primary, title: 'إرشادات متابعة التذكرة', body: 'أدخل رقم التذكرة الذي يبدأ بـ HLA- (تظهر بعد الإرسال أو في سجل التذاكر). الحالات: قيد المراجعة (قيد الفحص) • تم الرد (وصل رد الفريق) • مغلقة (تم الحل وإغلاق الطلب).'), const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: trackCtrl,
                      textDirection: TextDirection.ltr,
                      style: const TextStyle(color: Colors.white),
                      decoration: _glassFieldDeco('رقم التذكرة (HLA-...)', primary),
                    ),
                  ),
                  const SizedBox(width: 8),
                  ElevatedButton(
                    onPressed: () {
                      final q = trackCtrl.text.trim().toUpperCase();
                      SupportTicket? match;
                      for (final t in existingTickets) {
                        if (t.id.toUpperCase() == q) {
                          match = t;
                          break;
                        }
                      }
                      setState(() {
                        searched = true;
                        foundTicket = match;
                      });
                    },
                    child: const Text('بحث'),
                  ),
                ],
              ),
              if (searched) ...[
                const SizedBox(height: 10),
                if (foundTicket == null)
                  const Text(
                    'لم يتم العثور على تذكرة بهذا الرقم.',
                    style: TextStyle(
                      color: Color(0xFFFCA5A5),
                      fontWeight: FontWeight.w700,
                    ),
                  )
                else
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: const Color.fromRGBO(255, 255, 255, 0.14),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: const Color.fromRGBO(255, 255, 255, 0.28),
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '${foundTicket!.id} — ${foundTicket!.status}',
                          style: const TextStyle(
                            fontWeight: FontWeight.w800,
                            color: Color(0xFF99F6E4),
                          ),
                        ),
                        Text(
                          'السبب: ${foundTicket!.reason}',
                          style: const TextStyle(color: Colors.white),
                        ),
                        if (foundTicket!.reply.isNotEmpty)
                          Text(
                            'رد الإدارة: ${foundTicket!.reply}',
                            style: const TextStyle(
                              color: Color(0xFF6EE7B7),
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                      ],
                    ),
                  ),
              ],
            ],
          ],
        );
      },
    ),
  );
}class _HalaaRightScrollBody extends StatefulWidget { const _HalaaRightScrollBody({required this.primary, required this.child}); final Color primary; final Widget child; @override State<_HalaaRightScrollBody> createState() => _HalaaRightScrollBodyState(); } class _HalaaRightScrollBodyState extends State<_HalaaRightScrollBody> { late final ScrollController _ctrl; @override void initState() { super.initState(); _ctrl = ScrollController(); } @override void dispose() { _ctrl.dispose(); super.dispose(); } @override Widget build(BuildContext context) { final parentDir = Directionality.of(context); return Directionality(textDirection: TextDirection.ltr, child: RawScrollbar(controller: _ctrl, thumbVisibility: true, trackVisibility: true, interactive: true, thickness: 5, radius: const Radius.circular(8), thumbColor: widget.primary.withValues(alpha: 0.80), trackColor: widget.primary.withValues(alpha: 0.16), child: Directionality(textDirection: parentDir, child: SingleChildScrollView(controller: _ctrl, physics: const ClampingScrollPhysics(), padding: const EdgeInsets.only(right: 12), child: widget.child)))); } } class _SupportGuideBox extends StatelessWidget { const _SupportGuideBox({required this.primary, required this.title, required this.body}); final Color primary; final String title; final String body; @override Widget build(BuildContext context) { return Container(width: double.infinity, padding: const EdgeInsets.all(10), decoration: BoxDecoration(color: primary.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(12), border: Border.all(color: primary.withValues(alpha: 0.45))), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(title, style: TextStyle(color: primary, fontWeight: FontWeight.w800, fontSize: 12.5)), const SizedBox(height: 4), Text(body, style: const TextStyle(color: Colors.white, fontSize: 11.5, height: 1.45))])); } } String _supportReasonHint(String reason, List<String> reasons) { final idx = reasons.indexOf(reason); switch (idx) { case 0: return 'اذكر عنوان IP أو الرسالة الظاهرة عند الدخول والوقت التقريبي للمشكلة.'; case 1: return 'أدخل البريد الإلكتروني أو اسم المستخدم المرتبط بالحساب ووصفاً دقيقاً للمشكلة.'; case 2: return 'اذكر رقم المعاملة أو المبلغ وطريقة الدفع وتوقيت العملية.'; case 3: return 'اذكر رقم الغرفة أو اسمها وتوقيت الحادثة وأي تفاصيل إضافية.'; case 4: return 'شاركنا فكرتك أو الميزة التي تود إضافتها مع توضيح سبب أهميتها.'; case 5: return 'اشرح المشكلة أو الاستفسار بوضوح مع ذكر أي أرقام أو توقيتات ذات صلة.'; default: return 'اختر نوع المشكلة أولاً لعرض الإرشاد المناسب لما يُفضّل كتابته.'; } }
