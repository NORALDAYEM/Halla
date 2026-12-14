/// Centralized authentication localization & identifier detection service.
/// Supports Arabic (`ar`) and English (`en`) via a central key map.
class AuthI18n {
  AuthI18n._();

  static const Map<String, Map<String, String>> _messages = {
    'enter_identifier': {
      'ar': 'يرجى إدخال البريد الإلكتروني أو اسم المستخدم أو رقم الهاتف.',
      'en': 'Please enter your email, username, or phone number.',
    },
    'enter_password': {
      'ar': 'يرجى إدخال كلمة المرور.',
      'en': 'Please enter your password.',
    },
    'invalid_credentials': {
      'ar': 'بيانات تسجيل الدخول غير صحيحة.',
      'en': 'Invalid login credentials.',
    },
    'server_unreachable': {
      'ar': 'تعذر الاتصال بالسيرفر، يرجى المحاولة مرة أخرى.',
      'en': 'Unable to reach the server. Please try again.',
    },
    'check_internet': {
      'ar': 'يرجى التحقق من اتصال الإنترنت.',
      'en': 'Please check your internet connection.',
    },
    'otp_sent': {
      'ar': 'تم إرسال رمز التحقق.',
      'en': 'Verification code sent.',
    },
    'recovery_email_sent': {
      'ar': 'إذا كان البريد مسجلاً، ستصلك رسالة استعادة.',
      'en': 'If the email is registered, a recovery message will be sent.',
    },
    'otp_expired': {
      'ar': 'انتهت صلاحية رمز التحقق، يرجى طلب رمز جديد.',
      'en': 'Verification code expired. Please request a new code.',
    },
    'login_success': {
      'ar': 'تم تسجيل الدخول بنجاح.',
      'en': 'Signed in successfully.',
    },
    'loading_account': {
      'ar': 'جارٍ تحميل بيانات حسابك.',
      'en': 'Loading your account data.',
    },
    'session_expired': {
      'ar': 'انتهت صلاحية الجلسة، يرجى تسجيل الدخول مرة أخرى.',
      'en': 'Session expired. Please sign in again.',
    },
    'account_linked': {
      'ar': 'تم ربط الحساب بنجاح.',
      'en': 'Account linked successfully.',
    },
    'cannot_unlink_last': {
      'ar': 'لا يمكن إلغاء ربط آخر وسيلة دخول متاحة لحسابك.',
      'en': 'Cannot unlink the last remaining sign-in method.',
    },
    'account_restricted': {
      'ar': 'الحساب مقيد أو موقوف حاليًا.',
      'en': 'This account is currently restricted or suspended.',
    },
    'too_many_attempts': {
      'ar': 'محاولات فاشلة متكررة، يرجى الانتظار قليلًا ثم المحاولة مجددًا.',
      'en': 'Too many failed attempts. Please wait and try again later.',
    },
    'session_revoked': {
      'ar': 'تم إنهاء الجلسة بنجاح.',
      'en': 'Session revoked successfully.',
    },
    'all_sessions_revoked': {
      'ar': 'تم تسجيل الخروج من جميع الأجهزة بنجاح.',
      'en': 'Signed out from all devices successfully.',
    },
    'recovery_completed': {
      'ar': 'تم تحديث بيانات الأمان واستعادة الحساب بنجاح.',
      'en': 'Security credentials updated successfully.',
    },
    'generic_error': {
      'ar': 'حدث خطأ غير متوقع، يرجى المحاولة لاحقًا.',
      'en': 'An unexpected error occurred. Please try again later.',
    },
  };

  /// Translates [key] into Arabic when [isArabic] is true, otherwise English.
  static String tr(String key, {bool isArabic = true}) {
    final entry = _messages[key];
    if (entry == null) return key;
    final lang = isArabic ? 'ar' : 'en';
    return entry[lang] ?? entry['en'] ?? key;
  }

  /// Detects whether [raw] is an `email`, `phone`, or `username`.
  static String detectIdentifierType(String raw) =>
      detectIdentifierTypeGlobal(raw);
}

/// Top-level helper that detects identifier type: `email`, `phone`, or `username`.
String detectIdentifierType(String raw) {
  final value = raw.trim();
  if (value.isEmpty) return 'username';

  final emailRegex = RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$');
  if (emailRegex.hasMatch(value)) {
    return 'email';
  }

  final normalizedPhone = value.replaceAll(RegExp(r'[\s\-\(\)]'), '');
  final phoneRegex = RegExp(r'^\+?[0-9]{7,15}$');
  if (phoneRegex.hasMatch(normalizedPhone)) {
    return 'phone';
  }

  return 'username';
}

String detectIdentifierTypeGlobal(String raw) => detectIdentifierType(raw);
