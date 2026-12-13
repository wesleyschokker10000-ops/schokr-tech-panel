import React from 'react';
import { ResourceFields } from '@/components/resources/ResourceFields';
import type { ResourceLimits } from '@/utils/resourceValidation';
import { WizardFormData } from './types';

export function StageResources({
  formData,
  setFormData,
  limits,
}: {
  formData: WizardFormData;
  setFormData: React.Dispatch<React.SetStateAction<WizardFormData>>;
  limits: ResourceLimits | null;
}) {
  return (
    <ResourceFields
      values={formData}
      onChange={(values) => setFormData((previous) => ({ ...previous, ...values }))}
      limits={limits}
      idPrefix="wizard"
      className="grid grid-cols-1 gap-4 md:grid-cols-3"
    />
  );
}
