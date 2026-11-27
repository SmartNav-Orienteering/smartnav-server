import * as Application from 'expo-application';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import type { DeviceInfo } from '../core/submission';
import { installId } from './store';

export function deviceInfo(): DeviceInfo {
  return {
    install_id: installId(),
    platform: Platform.OS,
    os_version: String(Device.osVersion ?? Platform.Version ?? ''),
    app_version: Application.nativeApplicationVersion ?? '1.0.0',
    model: Device.modelName ?? '',
  };
}
