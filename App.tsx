import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';
import { API_URL } from './src/api/client';
import { ErrorView, LoadingView } from './src/components/StateViews';
import { TabBar } from './src/components/TabBar';
import { Navigator } from './src/nav/Navigator';
import type { Route } from './src/nav/Navigator';
import { FeedScreen } from './src/screens/FeedScreen';
import { PostDetailScreen } from './src/screens/PostDetailScreen';
import { PostFormScreen } from './src/screens/PostFormScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { CurrentUserProvider } from './src/state/CurrentUser';
import { colors, insets } from './src/theme';

function renderRoute(route: Route) {
  switch (route.name) {
    case 'feed':
      return <FeedScreen />;
    case 'post':
      return <PostDetailScreen postId={route.postId} />;
    case 'postForm':
      return <PostFormScreen postId={route.postId} />;
    case 'profile':
      return <ProfileScreen userId={route.userId} />;
  }
}

export default function App() {
  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <CurrentUserProvider
        renderLoading={() => <LoadingView label="Connecting…" />}
        renderError={(message, retry) => (
          <ErrorView message={`${message}\n\nAPI: ${API_URL || '(not set)'}`} onRetry={retry} />
        )}
      >
        <Navigator
          renderRoute={renderRoute}
          renderTabBar={(tab, select) => <TabBar active={tab} onSelect={select} />}
        />
      </CurrentUserProvider>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, paddingTop: insets.top },
});
