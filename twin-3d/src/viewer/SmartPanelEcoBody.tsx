import React from 'react';
import { AppleHomeAppView } from './smartPanelAppleHome';
import { HomeAssistantAppView } from './smartPanelHa';
import { MiHomeAppView } from './smartPanelMiHome';
import type { SmartPanelViewModel } from './smartPanelShared';
import type { SmartPanelEcoStyle } from './smartPanelStyle';

export const SmartPanelEcoBody: React.FC<{ ecoStyle: SmartPanelEcoStyle; vm: SmartPanelViewModel }> = ({
  ecoStyle,
  vm,
}) => {
  if (ecoStyle === 'applehome') {
    return <AppleHomeAppView vm={vm} />;
  }
  if (ecoStyle === 'ha') {
    return <HomeAssistantAppView vm={vm} />;
  }
  return <MiHomeAppView vm={vm} />;
};
