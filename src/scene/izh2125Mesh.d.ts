export interface IzhMeshGroup {
  c: string;
  i: string;
}

export interface IzhMeshPart {
  name: string;
  pos: string;
  g: IzhMeshGroup[];
}

export interface IzhMeshBundle {
  wheel: string;
  parts: IzhMeshPart[];
}

declare const meshBundle: IzhMeshBundle;
export default meshBundle;
