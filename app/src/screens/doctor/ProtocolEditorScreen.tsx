import * as ImagePicker from 'expo-image-picker';
import React, { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { api, errorText, fieldErrors } from '../../api/client';
import { Appointment, MedFile, Protocol, Template } from '../../api/types';
import { AuthImage } from '../../components/common';
import { DynamicForm, ProtocolValues } from '../../components/DynamicForm';
import { useNoScreenshots } from '../../security/AppLock';
import { Badge, Button, Card, Chip, ErrorBox, Loader, Row, Screen, T, Title } from '../../ui/components';
import { C, S } from '../../ui/theme';
import { fmtDateTime } from '../../utils/format';
import { showAlert } from '../../platform/dialog';

export default function ProtocolEditorScreen({ route, navigation }: any) {
  useNoScreenshots();
  const a: Appointment = route.params.appointment;
  const [p, setP] = useState<Protocol | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [values, setValues] = useState<Record<string, any>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<'save' | 'sign' | 'upload' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const load = useCallback(async (templateId?: string) => {
    setErr(null);
    try {
      const q = templateId ? `?template_id=${templateId}` : '';
      const res = await api<Protocol>('GET', `/v1/doctor/appointments/${a.id}/protocol${q}`);
      setP(res);
      setValues(res.values || {});
      setDirty(false);
    } catch (e) {
      setErr(errorText(e));
    }
  }, [a.id]);

  useEffect(() => {
    load();
    api<{ items: Template[] }>('GET', '/v1/doctor/templates').then((r) => setTemplates(r.items)).catch(() => undefined);
  }, [load]);

  useEffect(() => {
    const unsub = navigation.addListener('beforeRemove', (e: any) => {
      if (!dirty) return;
      e.preventDefault();
      showAlert('Есть несохранённые изменения', 'Сохранить черновик перед выходом?', [
        { text: 'Остаться', style: 'cancel' },
        { text: 'Выйти без сохранения', style: 'destructive', onPress: () => navigation.dispatch(e.data.action) },
      ]);
    });
    return unsub;
  }, [navigation, dirty]);

  const change = (k: string, v: any) => {
    setValues((prev) => ({ ...prev, [k]: v }));
    setErrors((prev) => ({ ...prev, [k]: '' }));
    setDirty(true);
  };

  const submit = async (action: 'save' | 'sign') => {
    if (!p) return;
    setBusy(action);
    setErr(null);
    setErrors({});
    try {
      const res = await api<Protocol>('PUT', `/v1/doctor/appointments/${a.id}/protocol`, {
        body: { template_id: p.template_id, values, version: p.version, action },
      });
      setP({ ...res, files: p.files, patient_id: p.patient_id });
      setValues(res.values);
      setDirty(false);
      setSavedAt(res.updated || null);
      if (action === 'sign') showAlert('Протокол подписан', 'Заключение сохранено и доступно пациенту в приложении');
    } catch (e) {
      const fe = fieldErrors(e);
      if (fe) {
        setErrors(fe);
        setErr('Заполните обязательные поля');
      } else {
        setErr(errorText(e));
      }
    } finally {
      setBusy(null);
    }
  };

  const addMedia = async (fieldKey: string) => {
    const choose = (camera: boolean) => async () => {
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6, base64: true };
      const r = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (r.canceled || !r.assets?.[0]?.base64) return;
      setBusy('upload');
      try {
        const asset = r.assets[0];
        const mime = asset.mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
        const f = await api<{ id: string; url: string }>('POST', `/v1/doctor/appointments/${a.id}/files`, {
          body: { title: 'Снимок исследования', mime, data: asset.base64 },
        });
        const file: MedFile = { id: f.id, url: f.url, kind: 'image', title: 'Снимок исследования', mime, journal_id: a.id, created: new Date().toISOString() };
        setP((prev) => (prev ? { ...prev, files: [file, ...(prev.files || [])] } : prev));
        change(fieldKey, [...(Array.isArray(values[fieldKey]) ? values[fieldKey] : []), f.id]);
      } catch (e) {
        showAlert('Не удалось загрузить', errorText(e));
      } finally {
        setBusy(null);
      }
    };
    showAlert('Добавить снимок', '', [
      { text: 'Камера', onPress: choose(true) },
      { text: 'Галерея', onPress: choose(false) },
      { text: 'Отмена', style: 'cancel' },
    ]);
  };

  if (err && !p) return <Screen><ErrorBox text={err} onRetry={() => load()} /></Screen>;
  if (!p || !p.template) return <Screen><Loader text="Загружаем шаблон" /></Screen>;

  const signed = p.status === 'signed';

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <Title sub={`${a.patient?.fio || ''} · ${fmtDateTime(a.start)}`}>{p.template_name}</Title>
        <Row style={{ marginBottom: S.m, gap: 6, flexWrap: 'wrap' }}>
          <Badge label={signed ? 'подписан' : p.status === 'draft' ? 'черновик' : 'новый'} tone={signed ? 'ok' : 'warn'} />
          {p.version ? <Badge label={`версия ${p.version}`} /> : null}
          {p.prefilled?.length ? <Badge label={`${p.prefilled.length} поля из анкеты`} tone="accent" /> : null}
          {savedAt && !dirty ? <Badge label="сохранено" tone="primary" /> : null}
        </Row>

        {!signed && p.status === 'new' && templates.length > 1 ? (
          <>
            <T sub small style={{ marginBottom: S.s }}>Шаблон</T>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: S.m }}>
              {templates.map((t) => (
                <Chip key={t.id} label={t.name} active={t.id === p.template_id}
                      onPress={() => (dirty ? showAlert('Сменить шаблон?', 'Введённые данные будут потеряны', [
                        { text: 'Отмена', style: 'cancel' }, { text: 'Сменить', onPress: () => load(t.id) }]) : load(t.id))} />
              ))}
            </ScrollView>
          </>
        ) : null}

        {signed ? (
          <>
            <ProtocolValues template={p.template} values={p.values} />
            <Card>
              <T sub small>Подписано {p.signed_at ? fmtDateTime(p.signed_at) : ''}</T>
              <Row style={{ gap: S.l, marginTop: S.s }}>
                {p.signature_url ? <AuthImage path={p.signature_url} style={{ width: 150, height: 56, backgroundColor: '#fff' }} /> : null}
                {p.stamp_url ? <AuthImage path={p.stamp_url} style={{ width: 70, height: 70, backgroundColor: '#fff' }} /> : null}
              </Row>
            </Card>
          </>
        ) : (
          <DynamicForm
            template={p.template}
            values={values}
            onChange={change}
            errors={errors}
            prefilled={p.prefilled || []}
            files={p.files || []}
            onAddMedia={addMedia}
            onOpenFile={(f) => navigation.navigate('FileView', { file: f })}
          />
        )}

        {err ? <ErrorBox text={err} /> : null}
        {!signed ? (
          <>
            <Button title="Сохранить черновик" kind="secondary" loading={busy === 'save'} disabled={!!busy} onPress={() => submit('save')} />
            <Button title="Подписать и отправить" loading={busy === 'sign'} disabled={!!busy}
                    style={{ marginTop: S.s }}
                    onPress={() => showAlert('Подписать протокол?', 'После подписи изменить можно только дополнением. Заключение увидит пациент.', [
                      { text: 'Отмена', style: 'cancel' }, { text: 'Подписать', onPress: () => submit('sign') }])} />
            <T small sub style={{ marginTop: S.s, color: C.faint }}>Подпись — PNG-изображения подписи и печати врача, загруженные в MyDoc</T>
          </>
        ) : null}
        {busy === 'upload' ? <Loader text="Загружаем снимок" /> : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}
