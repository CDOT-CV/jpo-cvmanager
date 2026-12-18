import { PayloadAction, createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import AuthApi from "../apis/auth-api";
import {
  LocalStorageManager,
  SecureStorageManager,
  UserManager,
} from "../managers";
import { RootState } from "../store";

const authDataLocalStorage = LocalStorageManager.getAuthData();
const authLoginData = UserManager.isLoginActive(authDataLocalStorage)
  ? authDataLocalStorage
  : null;

export const keycloakLogin = createAsyncThunk(
  "user/login",
  async (token: string, { rejectWithValue }) => {
    try {
      if (token) {
        const authLoginData = await AuthApi.logIn(token);
        if (authLoginData?.data?.organizations?.length == 0) {
          console.error("User does not belong to any organizations");
          return rejectWithValue(
            "Login Unsuccessful: User does not belong to any organizations. Contact support for assistance.",
          );
        }
        return authLoginData;
      } else {
        console.error("Invalid token passed to user/login");
        return rejectWithValue(
          "Login Unsuccessful: No KeyCloak Token Please Refresh",
        );
      }
    } catch (exception_var) {
      console.error("Exception logging in user", exception_var);
      return rejectWithValue(
        `Login Unsuccessful: ${(exception_var as Error).message}`,
      );
    }
  },
);

export const userSlice = createSlice({
  name: "user",
  initialState: {
    loading: true,
    value: {
      authLoginData: authLoginData,
      organization: authLoginData?.data?.organizations?.[0],
      loginFailure: false,
      loginMessage: "",
      routeNotFound: false,
    },
  },
  reducers: {
    logout: (state) => {
      state.value.authLoginData = null;
      state.value.organization = null;
      LocalStorageManager.removeAuthData();
      SecureStorageManager.removeUserRole();
    },
    changeOrganization: (state, action: PayloadAction<number>) => {
      const organization =
        UserManager.getOrganization(
          state.value.authLoginData,
          action.payload,
        ) ?? state.value.organization;
      state.value.organization = organization;
      if (organization)
        SecureStorageManager.setUserRole({
          organization: organization.organization,
          name: organization.name,
          role: organization.role,
        });
    },
    changeOrganizationName: (state, action: PayloadAction<string>) => {
      const organization =
        UserManager.getOrganizationByName(
          state.value.authLoginData,
          action.payload,
        ) ?? state.value.organization;
      state.value.organization = organization;
      if (organization)
        SecureStorageManager.setUserRole({
          organization: organization.organization,
          name: organization.name,
          role: organization.role,
        });
    },
    addOrModifyOrgAssociationByOrgId: (
      state,
      action: PayloadAction<{
        name: string;
        organization: number;
        role: UserRole;
      }>,
    ) => {
      const authLoginData = state.value.authLoginData;
      if (!authLoginData?.token) {
        return;
      }

      const { name, organization, role } = action.payload;
      const existingOrg = authLoginData.data.organizations.find(
        (org) => org.organization === organization,
      );
      if (existingOrg) {
        existingOrg.role = role;
      } else {
        authLoginData.data.organizations.push({ name, role, organization });
      }
    },
    deleteOrgAssociationByOrgName: (state, action: PayloadAction<string>) => {
      if (!state.value.authLoginData) {
        return;
      }
      const index = state.value.authLoginData.data.organizations.findIndex(
        (org) => org.name === action.payload,
      );
      if (index > -1) {
        const updatedOrgList = state.value.authLoginData.data.organizations;
        updatedOrgList.splice(index, 1);
        state.value.authLoginData.data.organizations = [...updatedOrgList];
      }
    },
    deleteOrgAssociationByOrgId: (state, action: PayloadAction<number>) => {
      if (!state.value.authLoginData) {
        return;
      }
      const index = state.value.authLoginData.data.organizations.findIndex(
        (org) => org.organization === action.payload,
      );
      if (index > -1) {
        const updatedOrgList = state.value.authLoginData.data.organizations;
        updatedOrgList.splice(index, 1);
        state.value.authLoginData.data.organizations = [...updatedOrgList];
        if (state.value.organization?.organization === action.payload) {
          state.value.organization = updatedOrgList[0] ?? null;
          if (state.value.organization) {
            SecureStorageManager.setUserRole({
              organization: state.value.organization.organization,
              name: state.value.organization.name,
              role: state.value.organization.role,
            });
          } else {
            SecureStorageManager.removeUserRole();
          }
        }
      }
    },
    changeNameOfOrganization: (
      state,
      action: PayloadAction<{ id: number; newName: string }>,
    ) => {
      if (!state.value.authLoginData) {
        return;
      }
      const index = state.value.authLoginData.data.organizations.findIndex(
        (org) => org.organization === action.payload.id,
      );
      if (index > -1) {
        state.value.authLoginData.data.organizations[index].name =
          action.payload.newName;
        if (state.value.organization?.organization === action.payload.id) {
          state.value.organization =
            state.value.authLoginData.data.organizations[index];
          SecureStorageManager.setUserRole(state.value.organization);
        }
      }
    },
    setLoading: (state, action) => {
      state.loading = action.payload;
    },
    setLoginFailure: (state, action) => {
      state.value.loginFailure = action.payload;
    },
    setLoginMessage: (state, action) => {
      state.value.loginMessage = action.payload;
    },
    setRouteNotFound: (state, action) => {
      state.value.routeNotFound = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(keycloakLogin.pending, (state) => {
        state.value.loginMessage = "";
        state.loading = true;
      })
      .addCase(keycloakLogin.fulfilled, (state, action) => {
        state.loading = false;
        state.value.loginMessage = "";
        state.value.loginFailure = false;
        const selectedOrganizationId = state.value.organization?.organization;
        const selectedOrganization =
          selectedOrganizationId === undefined
            ? undefined
            : action.payload?.data?.organizations?.find(
                (org) => org.organization === selectedOrganizationId,
              );
        const organization =
          selectedOrganization ?? action.payload?.data?.organizations?.[0];
        state.value.authLoginData = action.payload;
        state.value.organization = organization;
        LocalStorageManager.setAuthData(action.payload);
        SecureStorageManager.setUserRole(organization);
      })
      .addCase(
        keycloakLogin.rejected,
        (state, action: PayloadAction<unknown>) => {
          state.loading = false;
          state.value.loginFailure = true;
          state.value.loginMessage = action.payload as string;
          LocalStorageManager.removeAuthData();
          SecureStorageManager.removeUserRole();
        },
      );
  },
});

export const {
  logout,
  changeOrganization,
  changeOrganizationName,
  addOrModifyOrgAssociationByOrgId,
  changeNameOfOrganization,
  deleteOrgAssociationByOrgName,
  deleteOrgAssociationByOrgId,
  setLoading,
  setLoginFailure,
  setRouteNotFound,
} = userSlice.actions;

export const selectAuthLoginData = (state: RootState) =>
  state.user.value.authLoginData;
export const selectToken = (state: RootState) =>
  state.user.value.authLoginData?.token;
export const selectRole = (state: RootState) =>
  state.user.value.organization?.role;
export const selectIsSuperUser = (state: RootState) =>
  state.user.value.authLoginData?.data?.super_user;
export const selectOrganizationName = (state: RootState) =>
  state.user.value.organization?.name;
export const selectOrganizationId = (state: RootState) =>
  state.user.value.organization?.organization;
export const selectName = (state: RootState) =>
  state.user.value.authLoginData?.data?.name;
export const selectEmail = (state: RootState) =>
  state.user.value.authLoginData?.data?.email;
export const selectSuperUser = (state: RootState) =>
  state.user.value.authLoginData?.data?.super_user;
export const selectTokenExpiration = (state: RootState) =>
  state.user.value.authLoginData?.expires_at;
export const selectLoginFailure = (state: RootState) =>
  state.user.value.loginFailure;
export const selectLoginMessage = (state: RootState) =>
  state.user.value.loginMessage;
export const selectRouteNotFound = (state: RootState) =>
  state.user.value.routeNotFound;
export const selectLoading = (state: RootState) => state.user.loading;
export const selectLoadingGlobal = (state: RootState) => {
  let loading = false;
  for (const [, value] of Object.entries(state)) {
    const valueObj = value as object;
    if ("loading" in valueObj) {
      const valLoading = valueObj as { loading: boolean };
      if (valLoading.loading) {
        loading = true;
        break;
      }
    }
  }
  return loading;
};
export const getFilteredOrganizationNameObjects = (
  organizationIds: number[],
  userOrganizations: UserAuthOrganization[],
  organizationDirectory: Pick<OrganizationDto, "id" | "name">[] = [],
) =>
  organizationIds.map((id) => ({
    id,
    name:
      organizationDirectory.find((org) => org.id === id)?.name ??
      userOrganizations.find((org) => org.organization === id)?.name ??
      id,
  }));

export const selectFilteredOrganizationNameObjects = (
  state: RootState,
  organizationIds: number[],
) =>
  getFilteredOrganizationNameObjects(
    organizationIds,
    state.user.value.authLoginData?.data.organizations ?? [],
  );

export const selectIsUserOrAbove = (state: RootState) => {
  if (selectIsSuperUser(state)) {
    return true;
  }
  const role = selectRole(state)?.toUpperCase();
  return role === "USER" || role === "OPERATOR" || role === "ADMIN";
};
export const selectIsOperatorOrAbove = (state: RootState) => {
  if (selectIsSuperUser(state)) {
    return true;
  }
  const role = selectRole(state)?.toUpperCase();
  return role === "OPERATOR" || role === "ADMIN";
};
export const selectIsAdminOrAbove = (state: RootState) => {
  if (selectIsSuperUser(state)) {
    return true;
  }
  const role = selectRole(state)?.toUpperCase();
  return role === "ADMIN";
};

export default userSlice.reducer;
