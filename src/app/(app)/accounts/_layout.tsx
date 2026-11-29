import { Stack } from 'expo-router';

export default function AccountsLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="new" options={{ presentation: 'modal' }} />
      <Stack.Screen name="[id]/index" />
      <Stack.Screen name="[id]/edit" options={{ presentation: 'modal' }} />
      <Stack.Screen name="payments" />
      <Stack.Screen name="plan" />
      <Stack.Screen name="goals/index" />
      <Stack.Screen name="goals/new" options={{ presentation: 'modal' }} />
      <Stack.Screen name="goals/[id]/index" />
      <Stack.Screen name="goals/[id]/edit" options={{ presentation: 'modal' }} />
      <Stack.Screen name="goals/[id]/contribute" options={{ presentation: 'modal' }} />
    </Stack>
  );
}
