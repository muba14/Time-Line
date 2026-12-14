import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:webview_flutter/webview_flutter.dart';

/// Key under which the game's progress JSON is stored on the device.
const String kSaveKey = 'time_line_save_v1';

/// Background colour shared with the game (assets/game/style.css).
const Color kBackground = Color(0xFF050816);

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await SystemChrome.setPreferredOrientations(<DeviceOrientation>[
    DeviceOrientation.portraitUp,
  ]);
  SystemChrome.setSystemUIOverlayStyle(const SystemUiOverlayStyle(
    statusBarColor: Colors.transparent,
    statusBarIconBrightness: Brightness.light,
    systemNavigationBarColor: kBackground,
    systemNavigationBarIconBrightness: Brightness.light,
  ));
  runApp(const TimeLineApp());
}

class TimeLineApp extends StatelessWidget {
  const TimeLineApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Time Line',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        brightness: Brightness.dark,
        scaffoldBackgroundColor: kBackground,
      ),
      home: const GameShell(),
    );
  }
}

/// Hosts the HTML5 game (assets/game) in a WebView and bridges it to the
/// device: progress is saved with shared_preferences, haptics use the
/// platform feedback API and the back button is forwarded to the game.
class GameShell extends StatefulWidget {
  const GameShell({super.key});

  @override
  State<GameShell> createState() => _GameShellState();
}

class _GameShellState extends State<GameShell> {
  late final WebViewController _controller;
  bool _ready = false;

  @override
  void initState() {
    super.initState();
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(kBackground)
      ..addJavaScriptChannel('TimeLineHost', onMessageReceived: _onMessage)
      ..setNavigationDelegate(
        NavigationDelegate(onPageFinished: (String url) => _onPageFinished()),
      )
      ..loadFlutterAsset('assets/game/index.html');
  }

  Future<void> _onPageFinished() async {
    final SharedPreferences prefs = await SharedPreferences.getInstance();
    final String? saved = prefs.getString(kSaveKey);
    if (saved != null) {
      await _controller.runJavaScript(
        'window.TL && window.TL.loadSave(${jsonEncode(saved)});',
      );
    }
    if (mounted) {
      setState(() => _ready = true);
    }
  }

  Future<void> _onMessage(JavaScriptMessage message) async {
    Object? decoded;
    try {
      decoded = jsonDecode(message.message);
    } on FormatException {
      return;
    }
    if (decoded is! Map<String, dynamic>) {
      return;
    }
    switch (decoded['type']) {
      case 'save':
        final Object? data = decoded['data'];
        if (data is String) {
          final SharedPreferences prefs = await SharedPreferences.getInstance();
          await prefs.setString(kSaveKey, data);
        }
      case 'haptic':
        switch (decoded['kind']) {
          case 'heavy':
            await HapticFeedback.heavyImpact();
          case 'medium':
            await HapticFeedback.mediumImpact();
          default:
            await HapticFeedback.lightImpact();
        }
      case 'exit':
        await SystemNavigator.pop();
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope<Object?>(
      canPop: false,
      onPopInvokedWithResult: (bool didPop, Object? result) {
        if (!didPop) {
          _controller.runJavaScript('window.TL && window.TL.back();');
        }
      },
      child: Scaffold(
        backgroundColor: kBackground,
        body: SafeArea(
          child: Stack(
            children: <Widget>[
              WebViewWidget(controller: _controller),
              IgnorePointer(
                child: AnimatedOpacity(
                  opacity: _ready ? 0 : 1,
                  duration: const Duration(milliseconds: 400),
                  child: const ColoredBox(
                    color: kBackground,
                    child: SizedBox.expand(),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
