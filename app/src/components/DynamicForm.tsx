import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MedFile, Template, TemplateField } from '../api/types';
import { Badge, Button, Chip, Icon, Input, Row } from '../ui/components';
import { C, F, R, S } from '../ui/theme';
import { Gallery } from './common';

export function DynamicForm({
  template,
  values,
  onChange,
  errors = {},
  prefilled = [],
  files = [],
  onAddMedia,
  onOpenFile,
  readOnly,
}: {
  template: Template;
  values: Record<string, any>;
  onChange: (key: string, value: any) => void;
  errors?: Record<string, string>;
  prefilled?: string[];
  files?: MedFile[];
  onAddMedia?: (fieldKey: string) => void;
  onOpenFile?: (f: MedFile) => void;
  readOnly?: boolean;
}) {
  return (
    <View>
      {template.sections.map((sec) => (
        <View key={sec.title} style={st.section}>
          <Text style={st.secTitle}>{sec.title}</Text>
          {sec.fields.map((f) => (
            <Field
              key={f.key}
              f={f}
              value={values[f.key]}
              onChange={(v) => onChange(f.key, v)}
              error={errors[f.key] || listError(errors, f.key)}
              prefilled={prefilled.includes(f.key)}
              files={files}
              onAddMedia={onAddMedia}
              onOpenFile={onOpenFile}
              readOnly={readOnly}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

function listError(errors: Record<string, string>, key: string) {
  const k = Object.keys(errors).find((x) => x.startsWith(key + '.'));
  return k ? errors[k] : undefined;
}

function Label({ f, prefilled }: { f: TemplateField; prefilled?: boolean }) {
  return (
    <Row style={{ marginBottom: 6, gap: 6 }}>
      <Text style={st.label}>
        {f.label}
        {f.required ? <Text style={{ color: C.danger }}> *</Text> : null}
        {f.unit ? <Text style={{ color: C.faint }}>, {f.unit}</Text> : null}
      </Text>
      {prefilled ? <Badge label="из анкеты пациента" tone="accent" /> : null}
    </Row>
  );
}

function Field({ f, value, onChange, error, prefilled, files, onAddMedia, onOpenFile, readOnly }: {
  f: TemplateField; value: any; onChange: (v: any) => void; error?: string; prefilled?: boolean;
  files: MedFile[]; onAddMedia?: (k: string) => void; onOpenFile?: (f: MedFile) => void; readOnly?: boolean;
}) {
  switch (f.type) {
    case 'select':
      return (
        <View style={st.field}>
          <Label f={f} prefilled={prefilled} />
          <View style={st.wrap}>
            {(f.options || []).map((o) => (
              <Chip key={o} label={o} active={value === o} onPress={readOnly ? undefined : () => onChange(value === o ? '' : o)} />
            ))}
          </View>
          {error ? <Text style={st.err}>{error}</Text> : null}
        </View>
      );
    case 'checkbox':
      return (
        <Pressable style={[st.field, st.check]} onPress={readOnly ? undefined : () => onChange(!value)}>
          <View style={[st.box, value ? { backgroundColor: C.primary, borderColor: C.primary } : null]}>
            {value ? <Icon name="checkmark" size={16} color="#fff" /> : null}
          </View>
          <Text style={{ fontSize: F.body, color: C.text, flex: 1 }}>{f.label}</Text>
        </Pressable>
      );
    case 'list':
      return <ListField f={f} value={Array.isArray(value) ? value : []} onChange={onChange} error={error} readOnly={readOnly} />;
    case 'media': {
      const ids: string[] = Array.isArray(value) ? value : [];
      const shown = files.filter((x) => ids.includes(x.id) || x.kind === 'image' || x.kind === 'video');
      return (
        <View style={st.field}>
          <Label f={f} />
          <Gallery files={shown} onOpen={(x) => onOpenFile?.(x)} />
          {!readOnly && onAddMedia ? (
            <Button title="Добавить снимок" icon="camera-outline" kind="secondary" onPress={() => onAddMedia(f.key)} style={{ marginTop: S.s }} />
          ) : null}
        </View>
      );
    }
    case 'date':
      return (
        <View style={st.field}>
          <Label f={f} prefilled={prefilled} />
          <Input value={value ?? ''} onChangeText={onChange} placeholder="ГГГГ-ММ-ДД" editable={!readOnly}
                 keyboardType="numbers-and-punctuation" maxLength={10} error={error} />
        </View>
      );
    default:
      return (
        <View style={st.field}>
          <Label f={f} prefilled={prefilled} />
          <Input
            value={value === undefined || value === null ? '' : String(value)}
            onChangeText={onChange}
            multiline={f.type === 'textarea'}
            keyboardType={f.type === 'number' ? 'decimal-pad' : 'default'}
            placeholder={f.hint || ''}
            editable={!readOnly}
            error={error}
            style={prefilled ? { backgroundColor: C.accentSoft } : undefined}
          />
        </View>
      );
  }
}

function ListField({ f, value, onChange, error, readOnly }: {
  f: TemplateField; value: Record<string, any>[]; onChange: (v: any) => void; error?: string; readOnly?: boolean;
}) {
  const items = f.item_fields || [];
  const update = (i: number, k: string, v: string) => onChange(value.map((row, j) => (j === i ? { ...row, [k]: v } : row)));
  return (
    <View style={st.field}>
      <Label f={f} />
      {value.map((row, i) => (
        <View key={i} style={st.listItem}>
          <Row style={{ justifyContent: 'space-between', marginBottom: S.s }}>
            <Text style={{ fontWeight: '600', color: C.sub }}>№ {i + 1}</Text>
            {!readOnly ? (
              <Pressable onPress={() => onChange(value.filter((_, j) => j !== i))}>
                <Text style={{ color: C.danger }}>Удалить</Text>
              </Pressable>
            ) : null}
          </Row>
          {items.map((it) => (
            <Input
              key={it.key}
              label={it.label + (it.required ? ' *' : '')}
              value={row[it.key] === undefined ? '' : String(row[it.key])}
              onChangeText={(v) => update(i, it.key, v)}
              keyboardType={it.type === 'number' ? 'number-pad' : 'default'}
              editable={!readOnly}
            />
          ))}
        </View>
      ))}
      {error ? <Text style={st.err}>{error}</Text> : null}
      {!readOnly ? (
        <Button title="Добавить назначение" icon="add" kind="secondary"
                onPress={() => onChange([...value, Object.fromEntries(items.map((x) => [x.key, '']))])} />
      ) : null}
    </View>
  );
}

export function ProtocolValues({ template, values }: { template: Template; values: Record<string, any> }) {
  return (
    <View>
      {template.sections.map((sec) => {
        const filled = sec.fields.filter((f) => f.type !== 'media' && !isEmpty(values[f.key]));
        if (!filled.length) return null;
        return (
          <View key={sec.title} style={{ marginBottom: S.m }}>
            <Text style={st.secTitle}>{sec.title}</Text>
            {filled.map((f) => (
              <View key={f.key} style={st.kv}>
                <Text style={st.kvK}>{f.label}</Text>
                {f.type === 'list' ? (
                  (values[f.key] as Record<string, any>[]).map((row, i) => (
                    <Text key={i} style={st.kvV}>
                      {i + 1}. {(f.item_fields || []).map((x) => row[x.key]).filter(Boolean).join(' · ')}
                    </Text>
                  ))
                ) : (
                  <Text style={st.kvV}>{f.type === 'checkbox' ? (values[f.key] ? 'да' : 'нет') : String(values[f.key])}{f.unit ? ' ' + f.unit : ''}</Text>
                )}
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
}

const isEmpty = (v: any) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

const st = StyleSheet.create({
  section: { backgroundColor: C.card, borderRadius: R.m, padding: S.l + 2, marginBottom: S.m },
  secTitle: { fontSize: F.h3, fontWeight: '700', color: C.text, letterSpacing: -0.2, marginBottom: S.m },
  field: { marginBottom: S.m },
  label: { fontSize: F.small, color: C.sub, fontWeight: '500', flexShrink: 1 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  err: { color: C.danger, fontSize: F.small, marginTop: 2 },
  check: { flexDirection: 'row', alignItems: 'center', gap: S.m },
  box: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  listItem: { backgroundColor: C.field, borderRadius: 16, padding: S.m + 2, marginBottom: S.s },
  kv: { paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
  kvK: { fontSize: F.small, color: C.sub, marginBottom: 2 },
  kvV: { fontSize: F.body, color: C.text, lineHeight: 21 },
});
