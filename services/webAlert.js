// react-native-web ships Alert.alert as an empty function, so every popup in the app
// (confirmations, "Sent", errors) silently does nothing in the browser. This replaces it
// with window.alert / window.confirm. Imported once from App.js; no effect on iOS/Android.
import { Alert, Platform } from 'react-native';

if (Platform.OS === 'web' && typeof window !== 'undefined') {
  Alert.alert = (title, message, buttons) => {
    const text = [title, message].filter(Boolean).join('\n\n');
    const list = Array.isArray(buttons) && buttons.length ? buttons : [{ text: 'OK' }];

    // Nothing to choose between: just show the message, then run its callback.
    if (list.length === 1) {
      window.alert(text);
      list[0].onPress?.();
      return;
    }

    // Two or more choices: OK runs the first action, Cancel runs the cancel button (if any).
    const cancel = list.find((b) => b.style === 'cancel');
    const actions = list.filter((b) => b !== cancel);
    for (const action of actions) {
      const prompt = actions.length > 1 ? `${text}\n\n${action.text || 'OK'}?` : text;
      if (window.confirm(prompt)) {
        action.onPress?.();
        return;
      }
    }
    cancel?.onPress?.();
  };
}
