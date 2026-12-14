import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

void main() {
  test('game bundle is present and talks to the Flutter host', () {
    final File html = File('assets/game/index.html');
    expect(html.existsSync(), isTrue);
    final String page = html.readAsStringSync();
    expect(page.contains('<canvas'), isTrue);
    for (final String script in <String>['engine.js', 'levels.js', 'game.js']) {
      expect(page.contains(script), isTrue, reason: '$script is linked');
      expect(File('assets/game/$script').existsSync(), isTrue, reason: '$script exists');
    }
    final String game = File('assets/game/game.js').readAsStringSync();
    expect(game.contains('TimeLineHost'), isTrue);
  });

  test('pubspec bundles the game assets', () {
    final String pubspec = File('pubspec.yaml').readAsStringSync();
    expect(pubspec.contains('- assets/game/'), isTrue);
  });

  test('every level has an id, a name and a par', () {
    final String levels = File('assets/game/levels.js').readAsStringSync();
    final RegExp level = RegExp(r'\{"world":\d,"id":"\d+-\d+","name":"[^"]+","par":\d+');
    expect(level.allMatches(levels).length, 80);
  });
}
