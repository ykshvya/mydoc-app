import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform } from 'react-native';
import { api, errorText } from '../../api/client';
import { useNoScreenshots } from '../../security/AppLock';
import { Button, Card, ErrorBox, Input, Loader, Screen, T, Title } from '../../ui/components';
import { C, S } from '../../ui/theme';

interface Form { title: string; fields: { key: string; label: string; type: string; required?: boolean }[] }

export default function QuestionnaireScreen({ route, navigation }: any) {
  useNoScreenshots();
  const { id, clinicId } = route.params;
  const [form, setForm] = useState<Form | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api<{ form: Form; values: Record<string, string> }>('GET', `/v1/patient/appointments/${id}/questionnaire`, { clinic: clinicId })
      .then((r) => { setForm(r.form); setValues(r.values); })
      .catch((e) => setErr(errorText(e)));
  }, [id, clinicId]);

  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api('PUT', `/v1/patient/appointments/${id}/questionnaire`, { clinic: clinicId, body: { values } });
      navigation.goBack();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (!form) return <Screen>{err ? <ErrorBox text={err} /> : <Loader />}</Screen>;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <Title sub="Ответы увидит только ваш врач">{form.title}</Title>
        <Card style={{ backgroundColor: C.accentSoft, borderColor: C.accentSoft }}>
          <T small>Чем подробнее, тем меньше вопросов на приёме. Можно изменить до визита.</T>
        </Card>
        {form.fields.map((f) => (
          <Input
            key={f.key}
            label={f.label + (f.required ? ' *' : '')}
            value={values[f.key] || ''}
            onChangeText={(v) => setValues({ ...values, [f.key]: v })}
            multiline={f.type === 'textarea'}
          />
        ))}
        {err ? <ErrorBox text={err} /> : null}
        <Button title="Сохранить анкету" loading={busy} disabled={!values.complaints?.trim()} onPress={save} style={{ marginTop: S.s }} />
      </Screen>
    </KeyboardAvoidingView>
  );
}
