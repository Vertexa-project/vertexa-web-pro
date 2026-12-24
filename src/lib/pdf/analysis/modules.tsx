// Módulos que as duas versões compartilham: cada um diz se tem dado e como desenhar.
import { View } from "@react-pdf/renderer";

import { NO_RECORD } from "@/lib/domain/analysis/delta";
import { brDate } from "@/lib/domain/analysis/next";
import { Text } from "../pdfText";
import type { Module, VersionProps } from "./AnalysisReport";
import { Block, List, Metrics, MuscleMap, Photos, Rings, Rows, Small, Steps, Trained } from "./blocks";

export const hasValue = (...items: Array<{ value: string }>) => items.some((m) => m.value !== NO_RECORD);

export function frontPhoto({ photos }: VersionProps, height: number): Module {
  const front = photos.filter((p) => p.label === "Frente" && (p.before || p.after));
  return { key: "frente", title: "Foto de frente", has: front.length > 0, node: () => <Block title="Antes e agora"><Photos views={front} height={height} /></Block> };
}

export function numbers({ model }: VersionProps): Module {
  const { weight, fat, muscle } = model.body;
  return { key: "numeros", title: "Peso, gordura e massa muscular", has: hasValue(weight, fat, muscle), node: () => <Block title="Seu corpo em números"><Metrics items={[weight, fat, muscle]} size={20} /></Block> };
}

export function rings({ model }: VersionProps): Module {
  const { areas } = model.routine;
  return { key: "aneis", title: "Adesão ao plano", has: areas.some((a) => a.percent != null), node: () => <Block title="Adesão ao plano"><Rings areas={areas} /></Block> };
}

export function steps({ model }: VersionProps): Module {
  return { key: "passos", title: "Próximos passos", has: model.next.steps.length > 0, node: () => <Block title="Próximos passos"><Steps steps={model.next.steps} /></Block> };
}

export function mapSummary({ model, images }: VersionProps, height: number, title = "Músculos treinados no período"): Module {
  return {
    key: "mapa", title: "Mapa muscular", has: model.training.hasStrength,
    node: () => (
      <Block title={title}>
        <View style={{ flexDirection: "row" }}>
          <MuscleMap muscles={model.training.muscles} images={images} height={height} />
          <View style={{ flex: 1, paddingLeft: 10 }}><Trained muscles={model.training.muscles} /></View>
        </View>
      </Block>
    ),
  };
}

export function schedule({ model }: VersionProps): Module {
  const { schedule: list, applications, returnOn } = model.next;
  return {
    key: "cronograma", title: "Cronograma e aplicações", has: list.length + applications.length > 0 || returnOn != null,
    node: () => (
      <View>
        {list.length ? (
          <Block title="Cronograma">
            <Rows max={8} columns={[{ key: "date", label: "Data" }, { key: "title", label: "Etapa", flex: 3 }, { key: "status", label: "Situação" }]} rows={list.slice(-8)} />
          </Block>
        ) : null}
        {applications.length ? (
          <Block title="Aplicações">
            <Rows max={6} columns={[{ key: "date", label: "Data" }, { key: "name", label: "Medicação", flex: 3 }, { key: "status", label: "Situação" }]} rows={applications.slice(-6)} />
          </Block>
        ) : null}
        {returnOn ? <Block title="Retorno marcado"><Text style={{ fontSize: 8.6 }}>{brDate(returnOn)}</Text></Block> : null}
        {list.length && applications.length ? null : <Small>{`${[list.length ? "" : "Cronograma", applications.length ? "" : "Aplicações"].filter(Boolean).join(" e ")}: ${NO_RECORD}.`}</Small>}
      </View>
    ),
  };
}

export function goals({ model }: VersionProps): Module {
  return { key: "metas", title: "Metas do próximo período", has: model.next.goals.length > 0, node: () => <Block title="Metas do próximo período"><List lines={model.next.goals} /><Small>Metas registradas pelo profissional.</Small></Block> };
}
