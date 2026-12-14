import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'package:halaa_admin_app/widgets/halaa_popups.dart';

void main() {
  testWidgets('ticket tracking input exposes its accessible label', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => Scaffold(
            body: TextButton(
              onPressed: () {
                showSupportPopup(
                  context: context,
                  existingTickets: const [],
                  onTicketCreated: (_) {},
                );
              },
              child: const Text('Open support'),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('Open support'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('متابعة تذكرة'));
    await tester.pumpAndSettle();

    final semantics = tester.ensureSemantics();
    expect(find.bySemanticsLabel(RegExp('رقم التذكرة')), findsAtLeastNWidgets(1));
    semantics.dispose();
  });
}
