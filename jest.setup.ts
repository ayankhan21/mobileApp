// Jest setup: runs before each test file (before any app module is imported).
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock';

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage);

// src/api/client.ts reads this at module load. Tests never hit a real server:
// every test stubs global fetch.
process.env.EXPO_PUBLIC_API_URL = 'http://test.local:4000/api';
