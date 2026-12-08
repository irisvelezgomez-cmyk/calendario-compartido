import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Redirect } from 'expo-router';
import { COLORS } from '@/constants/theme';
import { useSession } from '@/context/SessionContext';

export default function IndexScreen() {
  const { session, isLoading } = useSession();

  if (isLoading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color={COLORS.mediumBrown} />
      </View>
    );
  }

  return <Redirect href={session ? '/calendar' : '/pairing'} />;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.offWhite,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
