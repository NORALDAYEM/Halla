import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:halaa_user_app/screens/rooms/halaa_room_seats_grid.dart';

void main() {
  testWidgets('room seats expose screen-reader labels', (tester) async {
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: HalaaRoomSeatsGrid(
            seatCount: 2,
            seats: const [
              HalaaSeatModel(index: 1, state: HalaaSeatState.speaking, userName: 'أحمد', isHost: true),
              HalaaSeatModel(index: 2),
            ],
            onSeatTap: (_) {},
          ),
        ),
      ),
    );
    expect(find.bySemanticsLabel(RegExp('مقعد 1.*المضيف.*أحمد.*يتحدث الآن')), findsOneWidget);
    expect(find.bySemanticsLabel(RegExp('مقعد 2.*فارغ')), findsOneWidget);
    handle.dispose();
  });
}
