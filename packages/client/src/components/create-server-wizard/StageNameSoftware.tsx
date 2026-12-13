import React from 'react';
import { ValidatedInput as Input } from '@/components/ui/ValidatedInput';
import { Label } from '@/components/ui/Label';
import { Select } from '@/components/ui/Select';
import { WizardFormData } from './types';

interface StageNameSoftwareProps {
  formData: WizardFormData;
  setFormData: React.Dispatch<React.SetStateAction<WizardFormData>>;
  eggs: Array<{ eggId: number; name: string; dockerImage: string }>;
}

export function StageNameSoftware({ formData, setFormData, eggs }: StageNameSoftwareProps) {
  return (
    <div className="space-y-6">
      <div>
        <Label htmlFor="wizard-name">Server name</Label>
        <Input
          id="wizard-name"
          required
          maxLength={191}
          type="text"
          value={formData.name}
          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
          placeholder="My Server"
          className="mt-2"
          autoFocus
        />
        <p className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400">
          Choose a descriptive name for your server
        </p>
      </div>

      <div>
        <Label htmlFor="wizard-eggId">Software</Label>
        <Select
          id="wizard-eggId"
          value={formData.eggId}
          onChange={(value) => setFormData({ ...formData, eggId: value })}
          options={[
            { value: '', label: 'Select a software type' },
            ...eggs.map((egg) => ({
              value: egg.eggId.toString(),
              label: `${egg.name} (${egg.dockerImage})`,
            })),
          ]}
          placeholder="Select a software type"
          className="mt-2"
        />
        <p className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400">
          Select the software type you want to run on your server
        </p>
      </div>
    </div>
  );
}
